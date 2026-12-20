import { eventTarget, EVENTS as csEvents } from '@cornerstonejs/core';

/**
 * No iOS o worker de decodificação pula o rescale de modalidade quando o slope ou o
 * intercept não são inteiros (decodeImageFrameWorker: disableScale =
 * !canRenderFloat && hasFloatRescale), porque os pixels Float32 resultantes exigiriam
 * texturas float que o iOS não renderiza. A imagem chega ao viewport com os valores
 * CRUS armazenados, enquanto WindowCenter/WindowWidth continuam em unidades com
 * rescale (ex.: HU) — uma janela de osso de TC com RescaleSlope 2.0002442 aparece
 * toda branca no celular e normal no desktop.
 *
 * Confirmado ainda presente no @cornerstonejs/dicom-image-loader 5.29.8 (OHIF 3.14).
 *
 * Este listener aplica na CPU o rescale que foi pulado, arredondando para inteiro
 * (erro máximo de 0,5 HU): dado HU inteiro é exatamente o formato das TCs com slope
 * inteiro, que já renderizam corretamente em qualquer aparelho. Os handlers de
 * IMAGE_LOADED rodam antes de qualquer callback de viewport na mesma promise de
 * carga, então viewports e cache só veem a imagem corrigida.
 */
export default function initMissedRescaleFix(): () => void {
  const listener = (evt: Event) => {
    const image = (evt as CustomEvent).detail?.image;
    if (!image || image.color || image.__missedRescaleApplied) {
      return;
    }
    if (image.preScale?.scaled === true) {
      return; // o worker já aplicou o rescale
    }

    const slope = image.slope ?? 1;
    const intercept = image.intercept ?? 0;
    if (slope === 1 && intercept === 0) {
      return; // nada foi pulado
    }

    const src = image.voxelManager?.getScalarData?.() ?? image.getPixelData?.();
    if (!src || src instanceof Float32Array || src instanceof Float64Array) {
      return;
    }

    const len = src.length;
    const scaled = new Int32Array(len);
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < len; i++) {
      const v = Math.round(src[i] * slope + intercept);
      scaled[i] = v;
      if (v < min) {
        min = v;
      }
      if (v > max) {
        max = v;
      }
    }

    let pixelData: Int32Array | Uint16Array | Int16Array = scaled;
    if (min >= 0 && max <= 65535) {
      pixelData = Uint16Array.from(scaled);
    } else if (min >= -32768 && max <= 32767) {
      pixelData = Int16Array.from(scaled);
    }

    image.minPixelValue = min;
    image.maxPixelValue = max;
    image.dataType = pixelData.constructor.name;
    if (image.voxelManager) {
      image.voxelManager.getScalarData = () => pixelData;
    }
    image.getPixelData = () => pixelData;
    image.preScale = {
      enabled: true,
      scaled: true,
      scalingParameters: {
        rescaleSlope: slope,
        rescaleIntercept: intercept,
        modality: image.imageFrame?.modality,
      },
    };
    image.__missedRescaleApplied = true;
  };

  eventTarget.addEventListener(csEvents.IMAGE_LOADED, listener);
  return () => eventTarget.removeEventListener(csEvents.IMAGE_LOADED, listener);
}

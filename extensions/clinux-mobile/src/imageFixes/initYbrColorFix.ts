import { eventTarget, metaData, EVENTS as csEvents } from '@cornerstonejs/core';

/**
 * Transfer syntaxes cujo decoder devolve os pixels ainda em YCbCr, com resolução
 * completa (3 bytes por pixel), sem converter para RGB.
 */
const UNCONVERTED_YBR_TRANSFER_SYNTAXES = new Set([
  '1.2.840.10008.1.2.4.51', // JPEG Extended (Process 2 & 4)
  '1.2.840.10008.1.2.4.57', // JPEG Lossless, Non-Hierarchical (Process 14)
  '1.2.840.10008.1.2.4.70', // JPEG Lossless, First-Order Prediction
]);

/**
 * Imagens coloridas YBR_FULL_422 nesses transfer syntaxes aparecem esverdeadas:
 * o decoder entrega YCbCr com 3 bytes por pixel, e isColorConversionRequired() só
 * converte YBR_FULL_422 quando o tamanho corresponde ao formato subamostrado. Os
 * pixels acabam desenhados como se fossem RGB.
 *
 * Confirmado ainda presente no @cornerstonejs/dicom-image-loader 5.29.8 (OHIF 3.14).
 *
 * Converte YCbCr -> RGB (BT.601 full range) no IMAGE_LOADED, antes de qualquer
 * viewport ver a imagem.
 */
export default function initYbrColorFix(): () => void {
  const listener = (evt: Event) => {
    const image = (evt as CustomEvent).detail?.image;
    if (!image?.color || image.__ybrColorFixApplied) {
      return;
    }

    const imageFrame = image.imageFrame;
    if (imageFrame?.photometricInterpretation !== 'YBR_FULL_422') {
      return;
    }

    const pixelData = imageFrame.pixelData;
    if (!pixelData || pixelData.length !== 3 * image.rows * image.columns) {
      return;
    }

    const transferSyntaxUID =
      image.transferSyntaxUID ??
      image.data?.string?.('x00020010') ??
      metaData.get('transferSyntax', image.imageId)?.transferSyntaxUID;
    if (!UNCONVERTED_YBR_TRANSFER_SYNTAXES.has(transferSyntaxUID)) {
      return;
    }

    for (let i = 0; i < pixelData.length; i += 3) {
      const y = pixelData[i];
      const cb = pixelData[i + 1] - 128;
      const cr = pixelData[i + 2] - 128;
      let r = y + 1.402 * cr;
      let g = y - 0.344136 * cb - 0.714136 * cr;
      let b = y + 1.772 * cb;
      r = r < 0 ? 0 : r > 255 ? 255 : r;
      g = g < 0 ? 0 : g > 255 ? 255 : g;
      b = b < 0 ? 0 : b > 255 ? 255 : b;
      pixelData[i] = r;
      pixelData[i + 1] = g;
      pixelData[i + 2] = b;
    }

    imageFrame.photometricInterpretation = 'RGB';
    image.__ybrColorFixApplied = true;
  };

  eventTarget.addEventListener(csEvents.IMAGE_LOADED, listener);
  return () => eventTarget.removeEventListener(csEvents.IMAGE_LOADED, listener);
}

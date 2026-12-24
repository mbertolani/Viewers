/**
 * Ferramentas que a barra mobile alterna. Antes de ativar uma, todas são
 * colocadas em "enabled" para zerar os bindings: setToolPassive não remove os
 * bindings de toque e setToolActive acumula bindings sobre os anteriores.
 */
export const MOBILE_TOOLS = ['WindowLevel', 'Pan', 'Zoom', 'Length', 'StackScroll'];

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('toBlob falhou'))), 'image/png')
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * Compõe o canvas do viewport com a camada SVG das anotações (medidas, setas)
 * e devolve um PNG. Se a composição falhar, devolve só a imagem.
 */
async function composeViewportPng(
  canvas: HTMLCanvasElement,
  svgLayer: SVGSVGElement | null
): Promise<Blob> {
  const imageBlob = await canvasToPngBlob(canvas);
  if (!svgLayer) {
    return imageBlob;
  }

  const svgUrl = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(svgLayer)], {
      type: 'image/svg+xml;charset=utf-8',
    })
  );
  const imageUrl = URL.createObjectURL(imageBlob);
  try {
    const [baseImg, svgImg] = await Promise.all([loadImage(imageUrl), loadImage(svgUrl)]);
    const composed = document.createElement('canvas');
    composed.width = canvas.width;
    composed.height = canvas.height;
    const ctx = composed.getContext('2d');
    ctx.drawImage(baseImg, 0, 0);
    ctx.drawImage(svgImg, 0, 0, canvas.width, canvas.height);
    return await canvasToPngBlob(composed);
  } catch (e) {
    return imageBlob;
  } finally {
    URL.revokeObjectURL(svgUrl);
    URL.revokeObjectURL(imageUrl);
  }
}

export default function getCommandsModule({ servicesManager }: withAppTypes) {
  const actions = {
    /**
     * Ativa uma ferramenta no modo mobile: 1 dedo (e botão principal do mouse)
     * passa a acionar a ferramenta escolhida, em todos os tool groups.
     */
    setMobileTool: ({ toolName }: { toolName: string }) => {
      const { toolGroupService } = servicesManager.services;
      toolGroupService.getToolGroupIds().forEach(toolGroupId => {
        const toolGroup = toolGroupService.getToolGroup(toolGroupId);
        if (!toolGroup) {
          return;
        }
        MOBILE_TOOLS.forEach(name => {
          if (toolGroup.hasTool(name)) {
            toolGroup.setToolEnabled(name);
          }
        });
        if (!toolGroup.hasTool(toolName)) {
          return;
        }
        if (toolName === 'Zoom') {
          // Com pinchToZoom (padrão) o Zoom só responde a 2+ dedos. A ZoomTool escolhe
          // o touchDragCallback (pinça ou arrasto) só no construtor, então mudar a
          // configuração depois não basta: o arrasto com 1 dedo continuaria indo para
          // a pinça e não faria nada. Liga o arrasto de toque ao mesmo callback do mouse.
          toolGroup.setToolConfiguration('Zoom', { pinchToZoom: false });
          const zoomTool = toolGroup.getToolInstance('Zoom');
          if (zoomTool?.mouseDragCallback) {
            zoomTool.touchDragCallback = zoomTool.mouseDragCallback;
          }
        }
        toolGroup.setToolActive(toolName, {
          bindings: [{ mouseButton: 1 }, { numTouchPoints: 1 }],
        });
      });
    },

    /**
     * Copia a imagem do viewport ativo, com as anotações, para a área de
     * transferência. O ClipboardItem recebe uma Promise para que a escrita
     * aconteça ainda dentro do gesto do usuário (exigência do Safari/iOS).
     */
    copyViewportImageToClipboard: async () => {
      const { viewportGridService, cornerstoneViewportService, uiNotificationService } =
        servicesManager.services;
      const { activeViewportId } = viewportGridService.getState();
      const viewport = cornerstoneViewportService.getCornerstoneViewport(activeViewportId);
      const canvas = viewport?.getCanvas?.() as HTMLCanvasElement | undefined;

      if (!canvas) {
        uiNotificationService.show({
          title: 'Copiar imagem',
          message: 'Nenhuma imagem para copiar no viewport ativo.',
          type: 'error',
        });
        return;
      }

      const svgLayer = viewport.element?.querySelector('.svg-layer') as SVGSVGElement | null;

      try {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': composeViewportPng(canvas, svgLayer) }),
        ]);
        uiNotificationService.show({
          title: 'Imagem copiada',
          message: 'A imagem foi copiada para a área de transferência.',
          type: 'success',
        });
      } catch (e) {
        uiNotificationService.show({
          title: 'Erro ao copiar imagem',
          message: 'O navegador não permitiu o acesso à área de transferência.',
          type: 'error',
        });
      }
    },
  };

  return {
    actions,
    definitions: {
      setMobileTool: { commandFn: actions.setMobileTool },
      copyViewportImageToClipboard: { commandFn: actions.copyViewportImageToClipboard },
    },
    defaultContext: 'DEFAULT',
  };
}

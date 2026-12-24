import getCommandsModule, { MOBILE_TOOLS } from '../commandsModule';

/** ToolGroup falso que registra as chamadas, com uma ZoomTool como a do Cornerstone. */
function makeToolGroup(toolNames: string[]) {
  const zoomTool = {
    configuration: { pinchToZoom: true },
    mouseDragCallback: function mouseDrag() {},
    touchDragCallback: function pinch() {}, // o Cornerstone escolhe a pinça no construtor
  };
  const calls: string[] = [];
  return {
    calls,
    zoomTool,
    hasTool: (name: string) => toolNames.includes(name),
    setToolEnabled: (name: string) => calls.push(`enabled:${name}`),
    setToolActive: (name: string, options) => calls.push(`active:${name}:${JSON.stringify(options)}`),
    setToolConfiguration: (name: string, config) => {
      calls.push(`config:${name}:${JSON.stringify(config)}`);
      if (name === 'Zoom') {
        Object.assign(zoomTool.configuration, config);
      }
    },
    getToolInstance: (name: string) => (name === 'Zoom' ? zoomTool : undefined),
  };
}

function setup(groups: Record<string, ReturnType<typeof makeToolGroup>>, extra = {}) {
  const notifications = [];
  const servicesManager = {
    services: {
      toolGroupService: {
        getToolGroupIds: () => Object.keys(groups),
        getToolGroup: (id: string) => groups[id],
      },
      uiNotificationService: { show: n => notifications.push(n) },
      ...extra,
    },
  };
  const { actions, definitions } = getCommandsModule({ servicesManager } as any);
  return { actions, definitions, notifications };
}

describe('setMobileTool', () => {
  it('zera os bindings das ferramentas mobile e ativa a escolhida com 1 dedo', () => {
    const group = makeToolGroup(MOBILE_TOOLS);
    const { actions } = setup({ default: group });
    actions.setMobileTool({ toolName: 'Pan' });

    MOBILE_TOOLS.forEach(name => expect(group.calls).toContain(`enabled:${name}`));
    expect(group.calls.at(-1)).toBe(
      `active:Pan:${JSON.stringify({ bindings: [{ mouseButton: 1 }, { numTouchPoints: 1 }] })}`
    );
    // "enabled" vem antes de "active": setToolActive acumularia bindings antigos
    expect(group.calls.indexOf('enabled:Pan')).toBeLessThan(group.calls.length - 1);
  });

  it('Zoom: desliga a pinça e liga o arrasto de toque ao callback do mouse', () => {
    const group = makeToolGroup(MOBILE_TOOLS);
    const { actions } = setup({ default: group });
    actions.setMobileTool({ toolName: 'Zoom' });

    expect(group.zoomTool.configuration.pinchToZoom).toBe(false);
    // Sem isso o arrasto com 1 dedo continuaria indo para a pinça (2 dedos) e nada aconteceria
    expect(group.zoomTool.touchDragCallback).toBe(group.zoomTool.mouseDragCallback);
  });

  it('aplica em todos os tool groups e ignora grupos sem a ferramenta', () => {
    const withLength = makeToolGroup(MOBILE_TOOLS);
    const withoutLength = makeToolGroup(['WindowLevel', 'Pan']);
    const { actions } = setup({ default: withLength, mpr: withoutLength });
    actions.setMobileTool({ toolName: 'Length' });

    expect(withLength.calls.some(c => c.startsWith('active:Length'))).toBe(true);
    expect(withoutLength.calls.some(c => c.startsWith('active:'))).toBe(false);
    expect(withoutLength.calls).toEqual(['enabled:WindowLevel', 'enabled:Pan']);
  });

  it('está registrado como comando', () => {
    const { definitions } = setup({});
    expect(typeof definitions.setMobileTool.commandFn).toBe('function');
    expect(typeof definitions.copyViewportImageToClipboard.commandFn).toBe('function');
  });
});

describe('copyViewportImageToClipboard', () => {
  const viewportServices = viewport => ({
    viewportGridService: { getState: () => ({ activeViewportId: 'vp' }) },
    cornerstoneViewportService: { getCornerstoneViewport: () => viewport },
  });

  afterEach(() => {
    delete (global as any).ClipboardItem;
    delete (navigator as any).clipboard;
  });

  it('avisa quando não há imagem no viewport ativo', async () => {
    const { actions, notifications } = setup({}, viewportServices(undefined));
    await actions.copyViewportImageToClipboard();
    expect(notifications).toEqual([expect.objectContaining({ type: 'error' })]);
  });

  it('escreve um PNG na área de transferência e avisa o sucesso', async () => {
    const written = [];
    (global as any).ClipboardItem = class {
      constructor(public items) {}
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: async items => written.push(...items) },
    });
    const canvas = document.createElement('canvas');
    canvas.toBlob = cb => cb(new Blob(['png'], { type: 'image/png' }));
    const viewport = { getCanvas: () => canvas, element: document.createElement('div') };

    const { actions, notifications } = setup({}, viewportServices(viewport));
    await actions.copyViewportImageToClipboard();

    expect(written).toHaveLength(1);
    // A escrita recebe uma Promise do PNG: exigência do Safari para manter o gesto do usuário
    const blob = await written[0].items['image/png'];
    expect(blob.type).toBe('image/png');
    expect(notifications).toEqual([expect.objectContaining({ type: 'success' })]);
  });

  it('avisa o erro quando o navegador recusa a área de transferência', async () => {
    (global as any).ClipboardItem = class {
      constructor(public items) {}
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: async () => Promise.reject(new Error('NotAllowedError')) },
    });
    const canvas = document.createElement('canvas');
    canvas.toBlob = cb => cb(new Blob(['png'], { type: 'image/png' }));
    const viewport = { getCanvas: () => canvas, element: document.createElement('div') };

    const { actions, notifications } = setup({}, viewportServices(viewport));
    await actions.copyViewportImageToClipboard();
    expect(notifications).toEqual([expect.objectContaining({ type: 'error' })]);
  });
});

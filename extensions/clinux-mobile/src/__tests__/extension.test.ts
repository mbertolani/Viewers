// Registro da extensão sem carregar o OHIF/Cornerstone de verdade.
const listeners: Array<unknown> = [];
jest.mock('@cornerstonejs/core', () => ({
  EVENTS: { IMAGE_LOADED: 'IMAGE_LOADED' },
  eventTarget: {
    addEventListener: (_name: string, listener: unknown) => listeners.push(listener),
    removeEventListener: () => {},
  },
  metaData: { get: () => undefined },
}));
jest.mock('@ohif/ui-next', () => ({ AboutModal: () => null, InvestigationalUseDialog: () => null, Icons: {} }));
jest.mock('@ohif/core', () => ({ HangingProtocolService: { EVENTS: {} }, utils: {} }));

import extension from '../index';
import pkg from '../../package.json';

describe('@clinux/clinux-mobile (registro)', () => {
  it('id igual ao nome do pacote (contrato de extensão do OHIF)', () => {
    expect(extension.id).toBe(pkg.name);
    expect(extension.id).toBe('@clinux/clinux-mobile');
  });

  it('registra as correções de imagem uma única vez, mesmo com mais de um preRegistration', () => {
    extension.preRegistration();
    extension.preRegistration();
    expect(listeners).toHaveLength(2); // rescale do iOS + cor YBR
  });

  it('expõe os módulos com os nomes usados pelo config/clinux.js', () => {
    const args = {} as any;
    expect(extension.getLayoutTemplateModule(args).map(m => m.id)).toEqual(['mobileViewerLayout']);
    expect(extension.getHangingProtocolModule().map(m => m.name)).toEqual(['mobile']);
    expect(extension.getCustomizationModule().map(m => m.name)).toEqual(['clinux']);
    expect(Object.keys(extension.getCommandsModule({ servicesManager: {} } as any).definitions)).toEqual(
      ['setMobileTool', 'copyViewportImageToClipboard']
    );
  });
});

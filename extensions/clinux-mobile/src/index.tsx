import { id } from './id';
import './styles.css';

import getCommandsModule from './commandsModule';
import getCustomizationModule from './getCustomizationModule';
import getHangingProtocolModule from './getHangingProtocolModule';
import MobileViewerLayout from './MobileViewerLayout';
import initMissedRescaleFix from './imageFixes/initMissedRescaleFix';
import initYbrColorFix from './imageFixes/initYbrColorFix';

export { isMobileUI, detectMobileDevice } from './utils/isMobile';

let removeImageFixes: Array<() => void> = [];

/**
 * Extensão Clinux/Genesis:
 * - correções de imagem do Cornerstone (rescale no iOS, cor YBR em JPEG);
 * - layout e hanging protocol da interface mobile;
 * - comandos de ferramenta de toque e de copiar imagem;
 * - customizações (hora no overlay, botão Capture copia a imagem).
 *
 * O config/clinux.js decide, antes do app subir, se usa o layout mobile
 * (modesConfiguration) e aplica as customizações (customizationService.global).
 */
export default {
  id,

  preRegistration() {
    // Registradas uma vez para o app inteiro: valem para desktop e mobile.
    if (!removeImageFixes.length) {
      removeImageFixes = [initMissedRescaleFix(), initYbrColorFix()];
    }
  },

  getCommandsModule,
  getCustomizationModule,
  getHangingProtocolModule,

  getLayoutTemplateModule({ servicesManager, extensionManager, commandsManager, hotkeysManager }) {
    function MobileViewerLayoutWithServices(props) {
      return (
        <MobileViewerLayout
          servicesManager={servicesManager}
          extensionManager={extensionManager}
          commandsManager={commandsManager}
          hotkeysManager={hotkeysManager}
          {...props}
        />
      );
    }

    return [
      {
        name: 'mobileViewerLayout',
        id: 'mobileViewerLayout',
        component: MobileViewerLayoutWithServices,
      },
    ];
  },
};

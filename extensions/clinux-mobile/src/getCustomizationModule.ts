import ClinuxAboutModal from './ClinuxAboutModal';

/** HHMMSS(.ffffff) do DICOM -> HH:mm:ss, usado se o overlay não fornecer formatTime. */
function formatDicomTime(time: string): string {
  const digits = String(time).split('.')[0];
  const hh = digits.slice(0, 2);
  const mm = digits.slice(2, 4) || '00';
  const ss = digits.slice(4, 6) || '00';
  return hh ? `${hh}:${mm}:${ss}` : '';
}

type OverlayItem = { id: string; contentF?: (props: any) => string };
type ToolbarButton = { id: string; props?: Record<string, unknown> };

/**
 * Customizações Clinux/Genesis, aplicadas na fase `global` pelo config/clinux.js:
 *   customizationService.global: ['@clinux/clinux-mobile.customizationModule.clinux']
 *
 * Valem para desktop e mobile.
 */
const clinux = {
  // "Quem somos": logo Genesis, DicomVix Viewer e a versão do OHIF em que se baseia.
  'ohif.aboutModal': { $set: ClinuxAboutModal },

  // Data do estudo no overlay passa a mostrar também a hora.
  'viewportOverlay.topLeft': {
    $apply: (items: OverlayItem[] = []) =>
      items.map(item =>
        item.id !== 'StudyDate'
          ? item
          : {
              ...item,
              contentF: ({ referenceInstance, formatters }) => {
                const date = formatters.formatDate(referenceInstance.StudyDate);
                const { StudyTime } = referenceInstance;
                if (!StudyTime) {
                  return date;
                }
                const time = formatters.formatTime
                  ? formatters.formatTime(StudyTime)
                  : formatDicomTime(StudyTime);
                return time ? `${date} ${time}` : date;
              },
            }
      ),
  },

  // Botão "Capture" da barra copia a imagem (com anotações) para a área de
  // transferência, em vez de abrir o modal de download.
  'cornerstone.toolbarButtons': {
    $apply: (buttons: ToolbarButton[] = []) =>
      buttons.map(button =>
        button.id !== 'Capture'
          ? button
          : {
              ...button,
              props: {
                ...button.props,
                label: 'Copiar imagem',
                commands: 'copyViewportImageToClipboard',
              },
            }
      ),
  },
};

export default function getCustomizationModule() {
  return [
    {
      name: 'clinux',
      value: clinux,
    },
  ];
}

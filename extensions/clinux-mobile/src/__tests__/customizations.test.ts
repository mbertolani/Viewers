// O componente Sobre só usa o AboutModal; não compila o @ohif/ui-next inteiro no teste.
jest.mock('@ohif/ui-next', () => ({ AboutModal: () => null }));

import getCustomizationModule from '../getCustomizationModule';
import getHangingProtocolModule from '../getHangingProtocolModule';
import ClinuxAboutModal, { splitVersion } from '../ClinuxAboutModal';

const clinux = getCustomizationModule().find(entry => entry.name === 'clinux').value;

describe('Quem somos (modal Sobre)', () => {
  it('substitui o ohif.aboutModal pelo da Clinux/Genesis', () => {
    expect(clinux['ohif.aboutModal']).toEqual({ $set: ClinuxAboutModal });
  });

  it('separa a versão do OHIF em principal e beta', () => {
    expect(splitVersion('3.14.0')).toEqual(['3.14.0', '']);
    expect(splitVersion('3.12.0-beta.24\n')).toEqual(['3.12.0', 'beta.24']);
    expect(splitVersion(undefined)).toEqual(['', '']);
  });
});

describe('customização clinux', () => {
  const formatters = { formatDate: (d: string) => `D(${d})` };

  it('mostra data e hora do estudo no overlay', () => {
    const [studyDate, other] = clinux['viewportOverlay.topLeft'].$apply([
      { id: 'StudyDate', contentF: () => 'só data' },
      { id: 'SeriesDescription' },
    ]);
    expect(
      studyDate.contentF({
        referenceInstance: { StudyDate: '20261219', StudyTime: '143005.123' },
        formatters,
      })
    ).toBe('D(20261219) 14:30:05');
    expect(other).toEqual({ id: 'SeriesDescription' });
  });

  it('mostra só a data quando o estudo não tem hora', () => {
    const [studyDate] = clinux['viewportOverlay.topLeft'].$apply([{ id: 'StudyDate' }]);
    expect(studyDate.contentF({ referenceInstance: { StudyDate: '20261219' }, formatters })).toBe(
      'D(20261219)'
    );
  });

  it('usa o formatTime do overlay quando ele existe', () => {
    const [studyDate] = clinux['viewportOverlay.topLeft'].$apply([{ id: 'StudyDate' }]);
    expect(
      studyDate.contentF({
        referenceInstance: { StudyDate: '20261219', StudyTime: '0930' },
        formatters: { ...formatters, formatTime: () => '09:30' },
      })
    ).toBe('D(20261219) 09:30');
  });

  it('faz o botão Capture copiar a imagem, sem mexer nos outros botões', () => {
    const buttons = clinux['cornerstone.toolbarButtons'].$apply([
      { id: 'Capture', props: { icon: 'tool-capture', commands: 'showDownloadViewportModal' } },
      { id: 'Zoom', props: { commands: 'setToolActive' } },
    ]);
    expect(buttons[0].props).toMatchObject({
      icon: 'tool-capture',
      commands: 'copyViewportImageToClipboard',
    });
    expect(buttons[1].props.commands).toBe('setToolActive');
  });
});

describe('hanging protocol mobile', () => {
  it('registra o protocolo "mobile" com um único viewport', () => {
    const [{ name, protocol }] = getHangingProtocolModule();
    expect(name).toBe('mobile');
    expect(protocol.id).toBe('mobile');
    expect(protocol.stages[0].viewportStructure.properties).toEqual({ rows: 1, columns: 1 });
    expect(protocol.stages[0].viewports).toHaveLength(1);
  });
});

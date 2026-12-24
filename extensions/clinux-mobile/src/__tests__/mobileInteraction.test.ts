// Usa o formatPN real do OHIF sem carregar o @ohif/core inteiro.
jest.mock('@ohif/core', () => ({
  utils: { formatPN: jest.requireActual('../../../../platform/core/src/utils/formatPN').default },
}));

import {
  CLICK_AFTER_TAP_MS,
  TAP_MAX_MOVE_PX,
  TAP_MAX_MS,
  isTap,
  thumbnailUIDFromTarget,
} from '../utils/thumbnailTap';
import { currentPatientName } from '../utils/patientName';

describe('toque na thumbnail (isTap)', () => {
  const start = { x: 100, y: 200, time: 1000 };

  it('toque curto e parado é um tap', () => {
    expect(isTap(start, { x: 103, y: 204, time: 1150 })).toBe(true);
  });

  it('arrastar mais que o limite é rolagem, não tap', () => {
    expect(isTap(start, { x: 100, y: 200 + TAP_MAX_MOVE_PX + 1, time: 1100 })).toBe(false);
  });

  it('toque longo não é tap', () => {
    expect(isTap(start, { x: 100, y: 200, time: 1000 + TAP_MAX_MS + 1 })).toBe(false);
  });

  it('sem início ou fim não é tap', () => {
    expect(isTap(null, { x: 0, y: 0, time: 0 })).toBe(false);
    expect(isTap(start, null)).toBe(false);
  });

  it('o clique gerado depois do toque é ignorado por menos de 1 s', () => {
    expect(CLICK_AFTER_TAP_MS).toBeGreaterThan(300);
    expect(CLICK_AFTER_TAP_MS).toBeLessThanOrEqual(1000);
  });
});

describe('thumbnail tocada (thumbnailUIDFromTarget)', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div id="lista">
        <div id="thumbnail-1.2.3.4" data-cy="study-browser-thumbnail" role="button">
          <img id="imagem" />
          <span id="texto">CT</span>
          <button id="menu">...</button>
          <div role="menuitem" id="item">Excluir</div>
        </div>
      </div>`;
  });

  it('devolve o displaySetInstanceUID ao tocar na imagem ou no texto', () => {
    expect(thumbnailUIDFromTarget(document.getElementById('imagem'))).toBe('1.2.3.4');
    expect(thumbnailUIDFromTarget(document.getElementById('texto'))).toBe('1.2.3.4');
  });

  it('não abre a série ao tocar no menu da thumbnail', () => {
    expect(thumbnailUIDFromTarget(document.getElementById('menu'))).toBeNull();
    expect(thumbnailUIDFromTarget(document.getElementById('item'))).toBeNull();
  });

  it('fora de uma thumbnail devolve null', () => {
    expect(thumbnailUIDFromTarget(document.getElementById('lista'))).toBeNull();
    expect(thumbnailUIDFromTarget(null)).toBeNull();
  });
});

describe('nome do paciente na barra mobile (currentPatientName)', () => {
  const makeServices = ({ activeUID, displaySets }) => ({
    services: {
      viewportGridService: {
        getState: () => ({
          activeViewportId: 'vp',
          viewports: new Map(activeUID ? [['vp', { displaySetInstanceUIDs: [activeUID] }]] : []),
        }),
      },
      displaySetService: {
        getDisplaySetByUID: uid => displaySets.find(ds => ds.displaySetInstanceUID === uid),
        getActiveDisplaySets: () => displaySets,
      },
    },
  });
  const ds = (uid, PatientName) => ({
    displaySetInstanceUID: uid,
    instances: [{ PatientName }],
  });

  it('usa o paciente do exame no viewport ativo', () => {
    const sm = makeServices({
      activeUID: 'B',
      displaySets: [ds('A', 'SILVA^JOAO'), ds('B', 'SOUZA^MARIA')],
    });
    expect(currentPatientName(sm)).toBe('SOUZA, MARIA');
  });

  it('antes de o viewport ter imagem, usa o primeiro exame carregado', () => {
    const sm = makeServices({ activeUID: null, displaySets: [ds('A', 'SILVA^JOAO')] });
    expect(currentPatientName(sm)).toBe('SILVA, JOAO');
  });

  it('remove a vírgula de um "^" sobrando no fim do nome (como vem do Clinux)', () => {
    const sm = makeServices({ activeUID: 'A', displaySets: [ds('A', 'NOME COMPLETO DO PACIENTE^')] });
    expect(currentPatientName(sm)).toBe('NOME COMPLETO DO PACIENTE');
  });

  it('aceita o formato { Alphabetic } e devolve vazio sem nome', () => {
    expect(
      currentPatientName(makeServices({ activeUID: 'A', displaySets: [ds('A', { Alphabetic: 'X^Y' })] }))
    ).toBe('X, Y');
    expect(currentPatientName(makeServices({ activeUID: null, displaySets: [] }))).toBe('');
  });
});

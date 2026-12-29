// Testes da extensão Clinux do dicomjson (platform/app/public/clinux/clinux-dicomjson.mjs),
// carregada em runtime pelo config/clinux.js. Ela fica em public/ (vai para o dist como
// está), então os testes moram aqui e rodam no `test:scripts` do CI, com o Node.
//
// O módulo guarda estado (fila de pré-carga, exame selecionado): cada teste importa uma
// cópia nova (`?t=n`). OHIF e Cornerstone são simulados com o comportamento que importa:
// o pool de pedidos por prioridade, o filtro do stackContextPrefetch e o clearRequestStack.
import assert from 'node:assert/strict';
import test from 'node:test';

const MODULE_URL = new URL('../platform/app/public/clinux/clinux-dicomjson.mjs', import.meta.url);
let importCount = 0;
const freshModule = () => import(`${MODULE_URL.href}?t=${importCount++}`);
const tick = () => new Promise(resolve => setImmediate(resolve));

// --- Fakes ------------------------------------------------------------------------------

/** Estudos como o JSON do Clinux: sem PatientID/NumInstances no estudo. */
function makeStudies() {
  const study = (uid, StudyDate, StudyTime, nSeries) => ({
    StudyInstanceUID: uid,
    StudyDate,
    StudyTime,
    PatientId: `id-${uid}`,
    series: Array.from({ length: nSeries }, (_, s) => ({
      SeriesInstanceUID: `${uid}.s${s}`,
      instances: Array.from({ length: 3 }, (_, i) => ({ imageId: `${uid}.s${s}.i${i}` })),
    })),
  });
  return [
    study('A', '20261217', '0845', 2), // mais antigo
    study('B', '20261219', '0751', 1),
    study('C', '20261219', '2326', 3), // mais novo
    study('D', '20261219', '1050', 2),
  ];
}

/** Imita o dicomjson original da 3.14: initialize/getStudyInstanceUIDs/query.studies.search. */
function makeOriginalDicomJson(studies, { onInitialize } = {}) {
  const loaded = new Map();
  return {
    createDataSource: () => ({
      initialize: async ({ query }) => {
        const url = query.get('url');
        await onInitialize?.(url);
        loaded.set(url, studies);
      },
      getStudyInstanceUIDs: ({ query }) =>
        loaded.get(query.get('url'))?.map(study => study.StudyInstanceUID),
      query: {
        studies: {
          search: async ({ studyInstanceUid }) =>
            studies
              .filter(study => study.StudyInstanceUID === studyInstanceUid)
              .map(study => ({
                studyInstanceUid: study.StudyInstanceUID,
                date: study.StudyDate,
                time: study.StudyTime,
                mrn: study.PatientID, // o JSON do Clinux grava PatientId: fica undefined
                instances: study.NumInstances,
              })),
        },
      },
      retrieve: {
        series: { metadata: args => ({ retrieved: args }) },
      },
    }),
  };
}

/** RequestPoolManager do Cornerstone, com o que a pré-carga usa e o que a derrubava. */
function makeCornerstone({ cacheFull = () => false } = {}) {
  const pool = { prefetch: {} };
  const loaded = [];
  const cache = new Set();
  const cs = {
    imageLoadPoolManager: {
      addRequest: (requestFn, type, additionalDetails, priority = 0) => {
        (pool[type][priority] ||= []).push({ requestFn, type, additionalDetails, priority });
      },
      filterRequests: fn => {
        Object.keys(pool.prefetch).forEach(p => (pool.prefetch[p] = pool.prefetch[p].filter(fn)));
      },
      clearRequestStack: type => (pool[type] = { 0: [] }),
      getRequestPool: () => pool,
    },
    imageLoader: {
      loadAndCacheImage: async imageId => {
        loaded.push(imageId);
        cache.add(imageId);
      },
    },
    cache: {
      getCacheSize: () => (cacheFull() ? 950 : 0),
      getMaxCacheSize: () => 1000,
      getImageLoadObject: imageId => (cache.has(imageId) ? {} : undefined),
    },
  };
  /** Executa até n pedidos do pool, menor prioridade primeiro (como o Cornerstone). */
  const run = async (n = Infinity) => {
    for (let i = 0; i < n; i++) {
      const priority = Object.keys(pool.prefetch)
        .map(Number)
        .sort((a, b) => a - b)
        .find(p => pool.prefetch[p]?.length);
      if (priority === undefined) {
        return;
      }
      await pool.prefetch[priority].shift().requestFn();
    }
  };
  const queued = () => Object.values(pool.prefetch).flat();
  return { cs, pool, loaded, run, queued };
}

/** OHIF falso: serviços com assinaturas (pub/sub) e o extensionManager. */
function makeOhif({ studies, cornerstone }) {
  const handlers = {};
  const subscribe = (event, fn) => {
    handlers[event] = fn;
    return { unsubscribe() {} };
  };
  const displaySets = studies.flatMap(study =>
    study.series.map(series => ({
      StudyInstanceUID: study.StudyInstanceUID,
      displaySetInstanceUID: series.SeriesInstanceUID,
      imageIds: series.instances.map(i => i.imageId),
    }))
  );
  const state = { active: null, displaySets: [] };
  const servicesManager = {
    services: {
      displaySetService: {
        EVENTS: { DISPLAY_SETS_ADDED: 'added' },
        subscribe,
        getActiveDisplaySets: () => state.displaySets,
        getDisplaySetByUID: uid => displaySets.find(ds => ds.displaySetInstanceUID === uid),
      },
      viewportGridService: {
        EVENTS: { ACTIVE_VIEWPORT_ID_CHANGED: 'active', GRID_STATE_CHANGED: 'grid' },
        subscribe,
        getState: () => ({
          activeViewportId: 'vp',
          viewports: new Map([
            ['vp', { displaySetInstanceUIDs: state.active ? [state.active] : [] }],
          ]),
        }),
      },
    },
  };
  const original = makeOriginalDicomJson(studies);
  const extensionManager = {
    getModuleEntry: id =>
      id.includes('dataSourcesModule')
        ? original
        : { exports: { getCornerstoneLibraries: () => ({ cornerstone: cornerstone.cs }) } },
  };
  /** Exame aberto: séries dele adicionadas e uma série no viewport. */
  const openStudy = (studyUID, activeSeries) => {
    const added = displaySets.filter(ds => ds.StudyInstanceUID === studyUID);
    state.displaySets.push(...added);
    handlers.added({ displaySetsAdded: added });
    state.active = activeSeries ?? added[0].displaySetInstanceUID;
    handlers.grid();
  };
  const clickSeries = seriesUID => {
    state.active = seriesUID;
    handlers.grid();
  };
  return { servicesManager, extensionManager, openStudy, clickSeries, displaySets };
}

const seriesOrder = ids => [...new Set(ids.map(id => id.split('.i')[0]))];
const query = (search = 'url=https://exemplo/json') => new URLSearchParams(search);

// --- Data e hora / escolha do estudo -----------------------------------------------------

test('studyDateTimeKey ordena por data e hora (hora completada, fração descartada)', async () => {
  const { studyDateTimeKey } = await freshModule();
  assert.equal(studyDateTimeKey({ StudyDate: '20261219', StudyTime: '2326' }), '20261219232600');
  assert.equal(
    studyDateTimeKey({ StudyDate: '20261219', StudyTime: '235959.123' }),
    '20261219235959'
  );
  assert.equal(studyDateTimeKey({ StudyDate: '20261219' }), '20261219000000');
  assert.equal(studyDateTimeKey({ StudyDate: '2026-12-19', StudyTime: '07:51' }), '20261219075100');
  assert.equal(studyDateTimeKey({}), '');
  assert.equal(studyDateTimeKey({ StudyDate: 'abc' }), '');
});

test('resolvePrimaryStudyUIDs: sem pedido na URL abre só o mais novo', async () => {
  const { resolvePrimaryStudyUIDs, studyDateTimeKey } = await freshModule();
  const keys = new Map(makeStudies().map(s => [s.StudyInstanceUID, studyDateTimeKey(s)]));
  assert.deepEqual(resolvePrimaryStudyUIDs(['A', 'B', 'C', 'D'], query(), keys), ['C']);
});

test('resolvePrimaryStudyUIDs: StudyInstanceUIDs da URL tem precedência', async () => {
  const { resolvePrimaryStudyUIDs } = await freshModule();
  const keys = new Map([
    ['A', '20261217084500'],
    ['C', '20261219232600'],
  ]);
  assert.deepEqual(resolvePrimaryStudyUIDs(['A', 'C'], query('StudyInstanceUIDs=A'), keys), ['A']);
  assert.deepEqual(resolvePrimaryStudyUIDs(['A', 'C'], query('StudyInstanceUIDs=A,C'), keys), [
    'A',
    'C',
  ]);
  assert.deepEqual(
    resolvePrimaryStudyUIDs(['A', 'C'], query('StudyInstanceUIDs=A&StudyInstanceUIDs=C'), keys),
    ['A', 'C']
  );
  assert.deepEqual(resolvePrimaryStudyUIDs(['A', 'C'], query('StudyInstanceUID=A'), keys), ['A']);
  // UID que não está no JSON é ignorado e vale o mais novo
  assert.deepEqual(resolvePrimaryStudyUIDs(['A', 'C'], query('StudyInstanceUIDs=X'), keys), ['C']);
});

test('newestStudyUID: empate ou sem datas fica com o primeiro do JSON', async () => {
  const { newestStudyUID } = await freshModule();
  assert.equal(
    newestStudyUID(
      ['A', 'B'],
      new Map([
        ['A', '1'],
        ['B', '1'],
      ])
    ),
    'A'
  );
  assert.equal(newestStudyUID(['A', 'B'], new Map()), 'A');
  assert.equal(newestStudyUID(['A', 'B'], new Map([['B', '20261219000000']])), 'B');
});

// --- Data source: initialize, escolha, histórico -----------------------------------------

async function makeDataSource(studies = makeStudies(), windowExtras = {}) {
  const mod = await freshModule();
  const cornerstone = makeCornerstone();
  const ohif = makeOhif({ studies, cornerstone });
  globalThis.window = { location: { href: 'http://localhost:3000/' }, ...windowExtras };
  const api = mod.default
    .getDataSourcesModule()[0]
    .createDataSource({}, ohif.servicesManager, ohif.extensionManager);
  return { mod, api };
}

test('initialize + getStudyInstanceUIDs: abre o estudo mais novo do JSON', async t => {
  t.after(() => delete globalThis.window);
  const { api } = await makeDataSource();
  await api.initialize({ query: query() });
  assert.deepEqual(api.getStudyInstanceUIDs({ params: {}, query: query() }), ['C']);
});

test('histórico lista todos os estudos do JSON, do mais novo ao mais antigo, com contagem', async t => {
  t.after(() => delete globalThis.window);
  const studies = makeStudies();
  // Registro que o dicomjson original faz em MetadataProvider (uma entrada por instância)
  const registry = new Map(
    studies.flatMap(s =>
      s.series.flatMap(se =>
        se.instances.map(i => [i.imageId, { StudyInstanceUID: s.StudyInstanceUID }])
      )
    )
  );
  const { api } = await makeDataSource(studies, {
    '@ohif/core': { default: { classes: { MetadataProvider: { imageURIToUIDs: registry } } } },
  });
  await api.initialize({ query: query() });

  // O painel busca o estudo aberto e, pelo mrn dele, os anteriores (getStudiesForPatientByMRN)
  const [current] = await api.query.studies.search({ studyInstanceUid: 'C' });
  assert.ok(current.mrn, 'estudo sem PatientID recebe o mrn de grupo do JSON');
  assert.equal(current.instances, 9); // 3 séries x 3 imagens; sem isso o painel mostrava NaN

  const history = await api.query.studies.search({ patientId: current.mrn, disableWildcard: true });
  assert.deepEqual(
    history.map(s => s.studyInstanceUid),
    ['C', 'D', 'B', 'A'] // 19/12 23:26, 10:50, 07:51 e 17/12
  );
  assert.deepEqual(
    history.map(s => s.NumInstances),
    [9, 6, 3, 6]
  );
});

test('histórico: com PatientID de verdade no JSON, vale o mrn original', async t => {
  t.after(() => delete globalThis.window);
  const studies = makeStudies().map(s => ({ ...s, PatientID: 'P1' }));
  const { api } = await makeDataSource(studies);
  await api.initialize({ query: query() });
  const [current] = await api.query.studies.search({ studyInstanceUid: 'C' });
  assert.equal(current.mrn, 'P1');
});

test('clique no histórico: retrieve.series.metadata recebe filters vazio', async t => {
  t.after(() => delete globalThis.window);
  const { api } = await makeDataSource();
  assert.deepEqual(api.retrieve.series.metadata({ StudyInstanceUID: 'A' }), {
    retrieved: { StudyInstanceUID: 'A', filters: {} },
  });
});

// --- Pré-carga ---------------------------------------------------------------------------

async function setupPrefetch(options) {
  const mod = await freshModule();
  const studies = makeStudies();
  const cornerstone = makeCornerstone(options);
  const ohif = makeOhif({ studies, cornerstone });
  mod.default.preRegistration(ohif);
  // O estudo primário é registrado pelo getStudyInstanceUIDs do data source
  globalThis.window = { location: { href: 'http://localhost:3000/' } };
  const api = mod.default
    .getDataSourcesModule()[0]
    .createDataSource({}, ohif.servicesManager, ohif.extensionManager);
  await api.initialize({ query: query() });
  api.getStudyInstanceUIDs({ params: {}, query: query() });
  return { ...cornerstone, ...ohif };
}

test('pré-carga: começa pela série aberta e usa o pool prefetch com prioridade 10', async t => {
  t.after(() => delete globalThis.window);
  const p = await setupPrefetch();
  p.openStudy('C', 'C.s0');
  const [first] = p.queued();
  assert.equal(first.type, 'prefetch');
  assert.equal(first.priority, 10);
  // chave própria: o filtro do stackContextPrefetch (additionalDetails.imageId) não a remove
  assert.ok(first.additionalDetails.clinuxImageId);
  assert.equal(first.additionalDetails.imageId, undefined);
  await p.run();
  assert.deepEqual(seriesOrder(p.loaded), ['C.s0', 'C.s1', 'C.s2']);
});

test('pré-carga: clicar numa série põe ela e as vizinhas na frente (ordem closest)', async t => {
  t.after(() => delete globalThis.window);
  const p = await setupPrefetch();
  p.openStudy('C', 'C.s0');
  p.clickSeries('C.s2');
  await p.run();
  // os pedidos já entregues (até 12) terminam antes; depois vem a série clicada
  const afterClick = seriesOrder(p.loaded);
  assert.deepEqual(
    afterClick,
    ['C.s0', 'C.s1', 'C.s2'].filter(s => afterClick.includes(s))
  );
  assert.equal(p.loaded.length, 9);
});

test('pré-carga: não para quando o stackContextPrefetch descarta pedidos da série aberta', async t => {
  t.after(() => delete globalThis.window);
  const p = await setupPrefetch();
  p.openStudy('C', 'C.s0');
  // o Cornerstone filtra pedidos 'prefetch' das imagens da série aberta pelo imageId
  const openSeries = new Set(p.displaySets.find(d => d.displaySetInstanceUID === 'C.s0').imageIds);
  p.cs.imageLoadPoolManager.filterRequests(
    r => r.type !== 'prefetch' || !openSeries.has(r.additionalDetails.imageId)
  );
  await p.run();
  assert.equal(p.loaded.length, 9, 'todas as imagens do exame foram baixadas');
});

test('pré-carga: retoma depois que o Cornerstone esvazia a fila (clearRequestStack)', async t => {
  t.after(() => delete globalThis.window);
  const p = await setupPrefetch();
  p.openStudy('C', 'C.s0');
  await p.run(2);
  p.cs.imageLoadPoolManager.clearRequestStack('prefetch'); // ex.: cancelamento geral
  p.clickSeries('C.s1'); // qualquer novo ciclo reconcilia e devolve os pedidos perdidos
  await p.run();
  assert.equal(new Set(p.loaded).size, 9);
});

test('pré-carga: ao abrir outro exame pelo histórico, troca de exame', async t => {
  t.after(() => delete globalThis.window);
  const p = await setupPrefetch();
  p.openStudy('C', 'C.s0');
  await p.run(3);
  p.openStudy('A', 'A.s0');
  await p.run();
  const studiesLoaded = new Set(p.loaded.map(id => id.split('.')[0]));
  assert.ok(studiesLoaded.has('A'), 'o exame aberto pelo histórico foi pré-carregado');
  assert.equal(p.loaded.filter(id => id.startsWith('A.')).length, 6);
});

test('pré-carga: para quando o cache passa de 90%', async t => {
  t.after(() => delete globalThis.window);
  let full = false;
  const p = await setupPrefetch({ cacheFull: () => full });
  p.openStudy('C', 'C.s0');
  await p.run(1);
  full = true;
  p.clickSeries('C.s1');
  await p.run();
  assert.ok(p.loaded.length < 9, `parou antes do fim (${p.loaded.length} de 9)`);
});

// --- Barra de progresso do JSON ----------------------------------------------------------

/** DOM mínimo para a barra: elementos com style/textContent e um body. */
function makeFakeDom() {
  const byId = new Map();
  const texts = [];
  const element = tag => {
    const el = {
      tag,
      style: {},
      children: [],
      attributes: {},
      _text: '',
      set id(v) {
        this._id = v;
        byId.set(v, this);
      },
      get id() {
        return this._id;
      },
      set textContent(v) {
        this._text = v;
        if (v) texts.push(v);
      },
      get textContent() {
        return this._text;
      },
      setAttribute(k, v) {
        this.attributes[k] = v;
      },
      append(...nodes) {
        this.children.push(...nodes);
      },
      appendChild(node) {
        this.children.push(node);
      },
      remove() {
        byId.delete(this._id);
        this.removed = true;
      },
    };
    return el;
  };
  const document = {
    createElement: element,
    getElementById: id => byId.get(id) ?? null,
    body: element('body'),
  };
  return { document, texts, byId };
}

/** Resposta do JSON em pedaços espaçados, para a barra aparecer (> 200 ms). */
function slowJsonResponse({
  chunks = 6,
  chunkBytes = 1024 * 1024,
  gapMs = 60,
  length = true,
} = {}) {
  let sent = 0;
  const body = new ReadableStream({
    async pull(controller) {
      if (sent === chunks) {
        controller.close();
        return;
      }
      await new Promise(r => setTimeout(r, gapMs));
      sent += 1;
      controller.enqueue(new Uint8Array(chunkBytes));
    },
  });
  const headers = length ? { 'Content-Length': String(chunks * chunkBytes) } : {};
  return new Response(body, { status: 200, headers });
}

async function setupProgress(responseOptions) {
  const mod = await freshModule();
  const dom = makeFakeDom();
  const jsonUrl = 'https://exemplo/doJsonDownload?token=x';
  const otherCalls = [];
  const originalFetch = async url => {
    if (url === jsonUrl) {
      return slowJsonResponse(responseOptions);
    }
    otherCalls.push(url);
    return new Response('{}');
  };
  globalThis.window = { location: { href: 'http://localhost:3000/' }, fetch: originalFetch };
  globalThis.document = dom.document;
  let bytesReadByDicomJson = 0;
  let fetchDuringInitialize = null;
  const original = makeOriginalDicomJson(makeStudies(), {
    // o dicomjson original baixa o JSON com o fetch global, como na 3.14
    onInitialize: async url => {
      fetchDuringInitialize = window.fetch;
      await window.fetch('https://outro/servidor');
      const response = await window.fetch(url);
      bytesReadByDicomJson = (await response.arrayBuffer()).byteLength;
    },
  });
  const api = mod.default.getDataSourcesModule()[0].createDataSource(
    {},
    { services: {} },
    {
      getModuleEntry: () => original,
    }
  );
  return {
    run: () => api.initialize({ query: query(`url=${encodeURIComponent(jsonUrl)}`) }),
    dom,
    originalFetch,
    otherCalls,
    bytes: () => bytesReadByDicomJson,
    fetchDuringInitialize: () => fetchDuringInitialize,
  };
}

test('progresso: mostra a porcentagem, "Preparando exame…" e some ao terminar', async t => {
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const p = await setupProgress();
  await p.run();
  const labels = p.dom.texts.filter(
    text => text.startsWith('Carregando') || text.startsWith('Preparando')
  );
  assert.ok(
    labels.some(text => /Carregando exame… \d+%/.test(text)),
    labels.join(' | ')
  );
  assert.equal(labels.at(-1), 'Preparando exame…');
  assert.ok(p.dom.texts.includes('6,0 de 6,0 MB'));
  // o dicomjson leu o JSON inteiro: não há segundo download
  assert.equal(p.bytes(), 6 * 1024 * 1024);
  // o fetch original volta e o quadro sai da tela
  assert.equal(window.fetch, p.originalFetch);
  assert.notEqual(p.fetchDuringInitialize(), p.originalFetch);
  await new Promise(r => setTimeout(r, 350));
  assert.equal(p.dom.byId.get('clinux-json-progress'), undefined);
});

test('progresso: outros pedidos passam direto e, sem Content-Length, mostra só os MB', async t => {
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const p = await setupProgress({ length: false });
  await p.run();
  assert.deepEqual(p.otherCalls, ['https://outro/servidor']);
  assert.ok(p.dom.texts.includes('6,0 MB'), p.dom.texts.join(' | '));
  assert.ok(!p.dom.texts.some(text => /%/.test(text)));
});

test('progresso: carga rápida (cache) não chega a mostrar o quadro', async t => {
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const p = await setupProgress({ chunks: 1, gapMs: 1 });
  await p.run();
  await tick();
  assert.equal(p.dom.texts.length, 0);
});

// --- Campos do estudo no painel (data, hora, descrição) -------------------------------

test('normalizeStudyDate aceita os formatos de data que o Clinux pode gravar', async () => {
  const { normalizeStudyDate } = await freshModule();
  assert.equal(normalizeStudyDate('20261219'), '20261219');
  assert.equal(normalizeStudyDate('2026-12-19'), '20261219');
  assert.equal(normalizeStudyDate('2026.12.19'), '20261219');
  assert.equal(normalizeStudyDate('19/12/2026'), '20261219');
  assert.equal(normalizeStudyDate('9/1/2026'), '20260109');
  assert.equal(normalizeStudyDate(''), '');
  assert.equal(normalizeStudyDate(undefined), '');
});

test('fillStudyFields: sem data/hora/descrição no estudo, usa os da primeira imagem', async () => {
  const { fillStudyFields } = await freshModule();
  const metadata = { StudyDate: '20261219', StudyTime: '232601.000', StudyDescription: 'TC TORAX' };
  const data = {
    studies: [
      { StudyInstanceUID: 'X', series: [{ instances: [] }, { instances: [{ metadata }] }] },
      // o que já vem no estudo é mantido (só a data é normalizada)
      {
        StudyInstanceUID: 'Y',
        StudyDate: '17/12/2026',
        StudyTime: '0845',
        StudyDescription: 'RX',
        series: [{ instances: [{ metadata }] }],
      },
      { StudyInstanceUID: 'Z', series: [] },
    ],
  };
  assert.equal(fillStudyFields(data), data);
  assert.deepEqual(
    data.studies.map(({ StudyDate, StudyTime, StudyDescription }) => [
      StudyDate,
      StudyTime,
      StudyDescription,
    ]),
    [
      ['20261219', '232601.000', 'TC TORAX'],
      ['20261217', '0845', 'RX'],
      [undefined, undefined, undefined],
    ]
  );
});

test('initialize: o JSON lido pelo dicomjson já vem com os campos do estudo completados', async t => {
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const mod = await freshModule();
  const jsonUrl = 'https://exemplo/doJsonDownload?token=y';
  const json = {
    studies: [
      {
        StudyInstanceUID: 'X',
        series: [{ instances: [{ metadata: { StudyDate: '2026-12-19', StudyTime: '1050' } }] }],
      },
    ],
  };
  globalThis.window = {
    location: { href: 'http://localhost:3000/' },
    fetch: async () => new Response(JSON.stringify(json), { status: 200 }),
  };
  globalThis.document = makeFakeDom().document;
  let parsed;
  const original = makeOriginalDicomJson(makeStudies(), {
    onInitialize: async url => {
      parsed = await (await window.fetch(url)).json();
    },
  });
  const api = mod.default.getDataSourcesModule()[0].createDataSource(
    {},
    { services: {} },
    {
      getModuleEntry: () => original,
    }
  );
  await api.initialize({ query: query(`url=${encodeURIComponent(jsonUrl)}`) });
  assert.equal(parsed.studies[0].StudyDate, '20261219');
  assert.equal(parsed.studies[0].StudyTime, '1050');
});

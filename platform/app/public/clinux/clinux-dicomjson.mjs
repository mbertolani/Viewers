/**
 * Extensão Clinux do data source dicomjson, carregada em tempo de execução
 * (window.config.extensions em config/clinux.js). Não altera o código do OHIF:
 * pega o dicomjson original pelo extensionManager e envolve dois métodos.
 *
 * Só o estudo primário entra no retrieve inicial (viewport/thumbs): o pedido na URL
 * (StudyInstanceUIDs) ou, sem ele, o estudo MAIS NOVO do JSON (StudyDate + StudyTime).
 * Os demais ficam no _store e aparecem no histórico (todos os estudos do mesmo JSON);
 * o clique no painel chama retrieve.series.metadata.
 */
const DICOMJSON_ORIGINAL = '@ohif/extension-default.dataSourcesModule.dicomjson';
// mrn usado para agrupar no histórico os estudos de um JSON sem PatientID.
const JSON_GROUP_MRN = '__clinux_json__';
const CORNERSTONE_COMMON = '@ohif/extension-cornerstone.utilityModule.common';

// Estudos primários (os que o usuário abriu); o histórico não é pré-carregado.
const primaryStudyUIDs = new Set();
// imageIds já enfileirados, para não baixar duas vezes ao trocar de modo.
const queuedImageIds = new Set();
// Estudos que já tiveram displaySets criados (distingue o aberto pelo histórico).
const queuedStudies = new Set();

/**
 * Chave ordenável de data/hora do estudo: YYYYMMDD + HHMMSS (hora completada com
 * zeros, fração descartada). Sem data, '' — fica atrás de qualquer estudo datado.
 */
export function studyDateTimeKey({ StudyDate, StudyTime } = {}) {
  const date = String(StudyDate || '').replace(/\D/g, '');
  if (date.length !== 8) {
    return '';
  }
  const time = String(StudyTime || '')
    .split('.')[0]
    .replace(/\D/g, '')
    .slice(0, 6);
  return date + time.padEnd(6, '0');
}

/** Data DICOM (YYYYMMDD) a partir de YYYYMMDD, YYYY-MM-DD, YYYY.MM.DD ou DD/MM/YYYY. */
export function normalizeStudyDate(value) {
  const text = String(value ?? '').trim();
  const brazilian = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (brazilian) {
    const [, day, month, year] = brazilian;
    return year + month.padStart(2, '0') + day.padStart(2, '0');
  }
  const digits = text.replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(0, 8) : '';
}

/**
 * O painel de estudos lê data, hora e descrição do nível do estudo no JSON. Quando o
 * Clinux não os grava ali (ou grava a data em outro formato), usamos os da primeira
 * imagem do estudo, que sempre os traz no metadata. Altera `data` e o devolve.
 */
export function fillStudyFields(data) {
  data?.studies?.forEach(study => {
    const metadata =
      study?.series?.find(series => series?.instances?.length)?.instances[0]?.metadata || {};
    const date = normalizeStudyDate(study.StudyDate) || normalizeStudyDate(metadata.StudyDate);
    if (date) {
      study.StudyDate = date;
    }
    if (!study.StudyTime && metadata.StudyTime) {
      study.StudyTime = metadata.StudyTime;
    }
    if (!study.StudyDescription && metadata.StudyDescription) {
      study.StudyDescription = metadata.StudyDescription;
    }
  });
  return data;
}

/** UID do estudo mais novo; em empate (ou sem datas), o primeiro do JSON. */
export function newestStudyUID(allUIDs, dateKeys) {
  let newest = allUIDs[0];
  let newestKey = dateKeys?.get(newest) || '';
  allUIDs.forEach(uid => {
    const key = dateKeys?.get(uid) || '';
    if (key > newestKey) {
      newest = uid;
      newestKey = key;
    }
  });
  return newest;
}

/**
 * Estudos a abrir: os pedidos na URL que existem no JSON; sem pedido válido,
 * só o mais novo. `dateKeys`: Map StudyInstanceUID -> studyDateTimeKey().
 */
export function resolvePrimaryStudyUIDs(allUIDs, query, dateKeys) {
  if (!allUIDs?.length) {
    return allUIDs;
  }

  // Aceita ?StudyInstanceUIDs=A&StudyInstanceUIDs=B, ?StudyInstanceUIDs=A,B e
  // ?StudyInstanceUID=A. (getAll devolve "A,B" como um valor só: separa pela vírgula.)
  const values = [
    ...(query?.getAll ? query.getAll('StudyInstanceUIDs') : [query?.get?.('StudyInstanceUIDs')]),
    query?.get?.('StudyInstanceUID'),
  ];
  const requested = [];
  values.forEach(value =>
    String(value || '')
      .split(',')
      .map(part => part.trim())
      .forEach(uid => {
        if (uid && !requested.includes(uid)) {
          requested.push(uid);
        }
      })
  );

  const matched = requested.filter(uid => allUIDs.includes(uid));
  return matched.length ? matched : [newestStudyUID(allUIDs, dateKeys)];
}

/**
 * Progresso do download do JSON (DOM simples, fora do React): quadro centralizado
 * com o logo, "Carregando exame… 42%", a barra e "2,3 de 5,4 MB". Ao terminar o
 * download, mostra "Preparando exame…" enquanto o dicomjson processa as instâncias.
 * Só aparece se o carregamento passar de SHOW_DELAY_MS (JSON já em cache não pisca).
 */
const PROGRESS_SHOW_DELAY_MS = 200;
const PROGRESS_ID = 'clinux-json-progress';

const formatMB = bytes =>
  (bytes / (1024 * 1024)).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

function createJsonProgress() {
  let root = null;
  let bar = null;
  let label = null;
  let last = { loaded: 0, total: 0 };
  let finished = false;

  let detail = null;

  const render = () => {
    if (!root) {
      return;
    }
    const { loaded, total } = last;
    if (total > 0) {
      const percent = Math.min(100, Math.round((loaded / total) * 100));
      bar.style.width = `${percent}%`;
      label.textContent = percent >= 100 ? 'Preparando exame…' : `Carregando exame… ${percent}%`;
      detail.textContent = `${formatMB(Math.min(loaded, total))} de ${formatMB(total)} MB`;
    } else {
      // Sem Content-Length: não há porcentagem, só o volume já baixado.
      bar.style.width = loaded ? '100%' : '0%';
      label.textContent = 'Carregando exame…';
      detail.textContent = loaded ? `${formatMB(loaded)} MB` : '';
    }
  };

  const mount = () => {
    if (finished || root) {
      return;
    }
    document.getElementById(PROGRESS_ID)?.remove();
    root = document.createElement('div');
    root.id = PROGRESS_ID;
    root.setAttribute('role', 'progressbar');
    root.setAttribute('aria-label', 'Carregando exame');
    // Quadro centralizado: durante o download o OHIF ainda não desenhou nada e a
    // tela fica preta, então o progresso precisa estar no meio, bem visível.
    Object.assign(root.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '10000',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      pointerEvents: 'none',
      fontFamily: 'Inter, system-ui, sans-serif',
    });
    const card = document.createElement('div');
    Object.assign(card.style, {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: '12px',
      width: 'min(320px, calc(100vw - 48px))',
      padding: '24px',
      borderRadius: '12px',
      background: 'rgba(10, 16, 32, 0.92)',
      boxShadow: '0 8px 32px rgba(0, 0, 0, 0.5)',
      color: '#fff',
    });
    const logo = document.createElement('img');
    logo.src = '/clinux/genesis.png';
    logo.alt = 'Genesis';
    Object.assign(logo.style, { height: '28px', width: 'auto' });
    logo.onerror = () => logo.remove();
    label = document.createElement('div');
    Object.assign(label.style, { fontSize: '15px', fontWeight: '600' });
    const track = document.createElement('div');
    Object.assign(track.style, {
      width: '100%',
      height: '8px',
      borderRadius: '4px',
      overflow: 'hidden',
      background: 'rgba(255, 255, 255, 0.15)',
    });
    bar = document.createElement('div');
    Object.assign(bar.style, {
      height: '100%',
      width: '0%',
      borderRadius: '4px',
      background: 'hsl(var(--primary, 199 89% 48%))',
      transition: 'width 150ms ease-out',
    });
    track.appendChild(bar);
    detail = document.createElement('div');
    Object.assign(detail.style, {
      minHeight: '16px',
      fontSize: '12px',
      color: 'rgba(255, 255, 255, 0.7)',
    });
    card.append(logo, label, track, detail);
    root.appendChild(card);
    document.body.appendChild(root);
    render();
  };

  const timer = setTimeout(mount, PROGRESS_SHOW_DELAY_MS);

  return {
    update(loaded, total) {
      last = { loaded, total };
      render();
    },
    done() {
      finished = true;
      clearTimeout(timer);
      if (root) {
        const node = root;
        root = null;
        node.style.transition = 'opacity 300ms ease';
        node.style.opacity = '0';
        setTimeout(() => node.remove(), 300);
      }
    },
  };
}

const toHref = url => {
  try {
    return new URL(url, window.location.href).href;
  } catch (e) {
    return null;
  }
};

/**
 * Executa `run` (o initialize do dicomjson original) medindo o download do JSON.
 * Enquanto `run` executa, o fetch global é envolvido: só a resposta do endereço do
 * JSON tem o corpo trocado por um stream que conta os bytes (Content-Length dá o
 * total); qualquer outro pedido passa direto. O fetch original volta no fim.
 * Não há segundo download: o dicomjson lê o mesmo corpo, só que contado.
 */
async function withJsonProgress(jsonUrl, run) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return run();
  }
  const target = jsonUrl && toHref(jsonUrl);
  if (!target || typeof window.fetch !== 'function' || typeof ReadableStream !== 'function') {
    return run();
  }

  const progress = createJsonProgress();
  const originalFetch = window.fetch;
  const trackingFetch = async function (input, init) {
    const response = await originalFetch.call(this, input, init);
    const requestUrl = typeof input === 'string' ? input : input?.url || String(input);
    if (toHref(requestUrl) !== target || !response.body) {
      return response;
    }
    const total = Number(response.headers.get('Content-Length')) || 0;
    let loaded = 0;
    const reader = response.body.getReader();
    const counted = new ReadableStream({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) {
          progress.update(total || loaded, total);
          controller.close();
          return;
        }
        loaded += value.byteLength;
        progress.update(loaded, total);
        controller.enqueue(value);
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    });
    const counting = new Response(counted, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
    // O dicomjson lê o JSON com response.json(): completamos os campos do estudo
    // antes que ele guarde os objetos (ver fillStudyFields).
    const parseJson = counting.json.bind(counting);
    counting.json = async () => fillStudyFields(await parseJson());
    return counting;
  };

  window.fetch = trackingFetch;
  try {
    return await run();
  } finally {
    if (window.fetch === trackingFetch) {
      window.fetch = originalFetch;
    }
    progress.done();
  }
}

/**
 * Conta as imagens de cada estudo a partir do registro que o dicomjson original faz
 * ao carregar o JSON (MetadataProvider.addImageIdToUIDs para cada instância).
 * Usa o mapa interno `imageURIToUIDs` do @ohif/core (compartilhado com extensões em
 * runtime como window['@ohif/core']); se ele não existir numa versão futura, devolve
 * um mapa vazio e o painel volta a mostrar o que o OHIF mostraria.
 */
function countInstancesByStudy(studyUIDs) {
  const counts = new Map();
  try {
    const core = window['@ohif/core'];
    const provider = (core?.default ?? core)?.classes?.MetadataProvider;
    const registry = provider?.imageURIToUIDs;
    if (!(registry instanceof Map)) {
      return counts;
    }
    // Uma entrada por instância: a chave é a URI da imagem sem o número do frame.
    const wanted = new Set(studyUIDs);
    registry.forEach(uids => {
      const studyUID = uids?.StudyInstanceUID;
      if (wanted.has(studyUID)) {
        counts.set(studyUID, (counts.get(studyUID) || 0) + 1);
      }
    });
  } catch (e) {
    // sem contagem: mantém o comportamento original
  }
  return counts;
}

function createClinuxDicomJSONApi(dicomJsonConfig, servicesManager, extensionManager) {
  const original = extensionManager.getModuleEntry(DICOMJSON_ORIGINAL);
  if (!original) {
    throw new Error(`Data source original não encontrado: ${DICOMJSON_ORIGINAL}`);
  }
  const api = original.createDataSource(dicomJsonConfig, servicesManager, extensionManager);
  const initialize = api.initialize;
  const getStudyInstanceUIDs = api.getStudyInstanceUIDs;
  const retrieveSeriesMetadata = api.retrieve.series.metadata;
  const searchStudies = api.query.studies.search;
  // StudyInstanceUID -> chave de data/hora, lida após carregar o JSON.
  const dateKeys = new Map();
  // Todos os estudos do JSON carregado (o primário e os que vão para o histórico).
  let jsonStudyUIDs = [];
  // StudyInstanceUID -> número de imagens (o JSON do Clinux não traz NumInstances).
  let instanceCounts = new Map();

  /**
   * Histórico = todos os estudos do mesmo JSON. O painel busca os estudos anteriores
   * por PatientID (mrn), mas o JSON do Clinux grava o campo do estudo como
   * `PatientId` — o dicomjson do OHIF lê `PatientID`, recebe vazio e listaria só o
   * estudo aberto. Como é o Clinux quem escolhe o que vai no JSON, quando o estudo
   * não tem mrn ele recebe JSON_GROUP_MRN, e a busca por esse mrn devolve o JSON todo.
   * Se um dia o JSON trouxer PatientID, vale o comportamento original do OHIF.
   */
  const search = async param => {
    const [key, value] = Object.entries(param || {})[0] || [];
    let studies;
    if (key === 'patientId' && value === JSON_GROUP_MRN) {
      const found = await Promise.all(
        jsonStudyUIDs.map(uid => searchStudies({ studyInstanceUid: uid }))
      );
      studies = found.flat();
    } else {
      studies = (await searchStudies(param)) || [];
    }
    return studies
      .map(study => ({
        ...study,
        mrn: study.mrn || JSON_GROUP_MRN,
        // O JSON do Clinux não traz NumInstances: sem isso o painel mostra "NaN".
        instances: study.instances ?? instanceCounts.get(study.studyInstanceUid),
        NumInstances: study.NumInstances ?? instanceCounts.get(study.studyInstanceUid),
      }))
      .sort(
        // Mais novo primeiro. O painel ordena só pela data (sem hora) e mantém a
        // ordem recebida nos empates: assim, no mesmo dia, o mais recente vem antes.
        (a, b) =>
          studyDateTimeKey({ StudyDate: b.date, StudyTime: b.time }).localeCompare(
            studyDateTimeKey({ StudyDate: a.date, StudyTime: a.time })
          )
      );
  };

  return {
    ...api,
    query: {
      ...api.query,
      studies: { ...api.query.studies, search },
    },
    // O OHIF aguarda initialize() antes de chamar getStudyInstanceUIDs(), então as
    // datas já estão disponíveis na escolha do estudo a abrir.
    initialize: async args => {
      const jsonUrl = args?.url || args?.query?.get?.('url');
      const result = await withJsonProgress(jsonUrl, () => initialize(args));
      const query = args?.query || new URLSearchParams(args?.url ? { url: args.url } : {});
      const uids = getStudyInstanceUIDs({ ...args, query }) || [];
      jsonStudyUIDs = [...uids];
      instanceCounts = countInstancesByStudy(uids);
      await Promise.all(
        uids.map(async uid => {
          try {
            const [study] = await api.query.studies.search({ studyInstanceUid: uid });
            dateKeys.set(uid, studyDateTimeKey({ StudyDate: study?.date, StudyTime: study?.time }));
          } catch (e) {
            dateKeys.set(uid, '');
          }
        })
      );
      return result;
    },
    getStudyInstanceUIDs: args => {
      const uids = resolvePrimaryStudyUIDs(getStudyInstanceUIDs(args), args?.query, dateKeys);
      uids?.forEach(uid => primaryStudyUIDs.add(uid));
      return uids;
    },
    retrieve: {
      ...api.retrieve,
      series: {
        ...api.retrieve.series,
        // Clique no histórico chama metadata sem filters (só StudyInstanceUID).
        metadata: args => retrieveSeriesMetadata({ ...args, filters: args?.filters || {} }),
      },
    },
  };
}

/**
 * Pré-carga do exame selecionado: baixa todas as imagens de todas as séries dele,
 * começando pela série aberta no viewport ativo e seguindo para as vizinhas
 * (ordem "closest", a mesma do StudyPrefetcherService no projeto mobile antigo).
 *
 * Prioridades (no RequestPoolManager do Cornerstone, número menor sai antes):
 *   1. pool 'interaction' — a imagem que o usuário está vendo/rolando;
 *   2. stackContextPrefetch (pool 'prefetch', prioridade 0) — fatias em volta da
 *      posição atual da série aberta, ligado pelo próprio OHIF em cada viewport;
 *   3. esta pré-carga (pool 'prefetch', prioridade 10) — o resto do exame.
 *
 * A fila fica aqui, e só PREFETCH_IN_FLIGHT pedidos são entregues ao pool por vez.
 * Assim, ao clicar noutra série, a fila ainda não enviada é reordenada e a série
 * clicada passa na frente. Com tudo entregue ao pool de uma vez, isso não seria possível.
 * Para quando o cache passa de 90%, para não despejar o que já está carregado.
 *
 * Pedidos entregues podem sumir do pool sem executar: o stackContextPrefetch remove
 * os pedidos 'prefetch' das imagens da série aberta (filterRequests por
 * additionalDetails.imageId) a cada série/imagem nova, e clearRequestStack esvazia
 * tudo (saída do modo, cancelamento). Por isso: (1) os pedidos daqui usam a chave
 * `clinuxImageId`, que esses filtros não reconhecem; (2) reconcile() devolve à fila
 * qualquer pedido entregue que não começou e não está mais no pool. Sem isso o
 * limite em voo ficava ocupado por pedidos perdidos e a pré-carga parava.
 *
 * Exame selecionado = o do viewport ativo (ou o recém-aberto pelo histórico). Ao
 * trocar de exame a fila do anterior é descartada (os pedidos em voo terminam).
 */
const PREFETCH_PRIORITY = 10;
const PREFETCH_IN_FLIGHT = 12;
const CACHE_FULL_RATIO = 0.9;
const RECONCILE_INTERVAL_MS = 2000;

let selectedStudyUID = null;
let activeDisplaySetUID = null;
let pending = []; // [{ imageId, displaySetInstanceUID, studyUID }]
// Entregues ao pool e ainda não concluídos: imageId -> { request, started }
const delivered = new Map();
let reconcileTimer = null;

function getCornerstone(extensionManager) {
  const common = extensionManager.getModuleEntry(CORNERSTONE_COMMON);
  const cs = common?.exports?.getCornerstoneLibraries?.()?.cornerstone;
  return cs?.imageLoadPoolManager && cs?.imageLoader && cs?.cache ? cs : null;
}

function isCacheFull(cs) {
  return cs.cache.getCacheSize() >= cs.cache.getMaxCacheSize() * CACHE_FULL_RATIO;
}

function isCached(cs, imageId) {
  return !!(cs.cache.getImageLoadObject?.(imageId) || cs.cache.getImage?.(imageId));
}

/** Séries do exame selecionado, na ordem em que aparecem no painel. */
function studyDisplaySets(servicesManager) {
  return servicesManager.services.displaySetService
    .getActiveDisplaySets()
    .filter(ds => ds.StudyInstanceUID === selectedStudyUID);
}

/**
 * Reordena a fila: série ativa primeiro, depois as vizinhas em distância
 * crescente (para cima e para baixo). A ordem das imagens dentro da série é mantida.
 */
function reorderPending(servicesManager) {
  const order = studyDisplaySets(servicesManager).map(ds => ds.displaySetInstanceUID);
  const activeIndex = Math.max(0, order.indexOf(activeDisplaySetUID));
  const distance = new Map(order.map((uid, index) => [uid, Math.abs(index - activeIndex)]));
  const far = order.length;
  pending = pending
    .map((request, position) => ({ request, position }))
    .sort(
      (a, b) =>
        (distance.get(a.request.displaySetInstanceUID) ?? far) -
          (distance.get(b.request.displaySetInstanceUID) ?? far) || a.position - b.position
    )
    .map(({ request }) => request);
}

/** imageIds desta pré-carga que ainda estão na fila 'prefetch' do pool. */
function queuedInPool(cs) {
  const ids = new Set();
  const byPriority = cs.imageLoadPoolManager.getRequestPool?.()?.prefetch || {};
  Object.values(byPriority).forEach(requests =>
    requests.forEach(({ additionalDetails }) => {
      if (additionalDetails?.clinuxImageId) {
        ids.add(additionalDetails.clinuxImageId);
      }
    })
  );
  return ids;
}

/**
 * Pedidos entregues que não começaram e não estão mais no pool foram descartados
 * pelo Cornerstone: libera a vaga e, se ainda são do exame selecionado, devolve à
 * fila. (O pool tira o pedido e o executa na mesma volta síncrona, então "não
 * começou e não está no pool" só acontece com pedido descartado.)
 */
function reconcile(cs) {
  const lost = [];
  let inPool = null;
  delivered.forEach((entry, imageId) => {
    if (entry.started) {
      return;
    }
    inPool = inPool || queuedInPool(cs);
    if (!inPool.has(imageId)) {
      delivered.delete(imageId);
      if (entry.request.studyUID === selectedStudyUID) {
        lost.push(entry.request);
      } else {
        queuedImageIds.delete(imageId);
      }
    }
  });
  if (lost.length) {
    pending = [...lost, ...pending];
  }
  return lost.length;
}

function scheduleReconcile(servicesManager, extensionManager) {
  if (reconcileTimer || (!delivered.size && !pending.length)) {
    return;
  }
  reconcileTimer = setInterval(() => {
    if (!delivered.size && !pending.length) {
      clearInterval(reconcileTimer);
      reconcileTimer = null;
      return;
    }
    pump(servicesManager, extensionManager);
  }, RECONCILE_INTERVAL_MS);
}

/** Entrega ao pool do Cornerstone os próximos pedidos da fila, até o limite em voo. */
function pump(servicesManager, extensionManager) {
  const cs = getCornerstone(extensionManager);
  if (!cs) {
    return;
  }
  if (reconcile(cs)) {
    reorderPending(servicesManager);
  }
  while (delivered.size < PREFETCH_IN_FLIGHT && pending.length) {
    if (isCacheFull(cs)) {
      pending = []; // cache quase cheio: não despeja imagens já carregadas
      return;
    }
    const request = pending.shift();
    const { imageId } = request;
    if (isCached(cs, imageId) || delivered.has(imageId)) {
      continue;
    }
    const entry = { request, started: false };
    delivered.set(imageId, entry);
    cs.imageLoadPoolManager.addRequest(
      async () => {
        entry.started = true;
        try {
          if (isCacheFull(cs)) {
            // Cache quase cheio entre a entrega e a execução: não baixa nem despeja
            // o que já está carregado; a imagem pode voltar à fila depois.
            pending = [];
            queuedImageIds.delete(imageId);
            return;
          }
          await cs.imageLoader.loadAndCacheImage(imageId);
        } catch (e) {
          queuedImageIds.delete(imageId); // permite nova tentativa depois
        } finally {
          if (delivered.get(imageId) === entry) {
            delivered.delete(imageId);
          }
          pump(servicesManager, extensionManager);
        }
      },
      'prefetch',
      // Não usar a chave `imageId`: o stackContextPrefetch e o cancelLoadImage
      // descartam pedidos 'prefetch' por ela.
      { clinuxImageId: imageId },
      PREFETCH_PRIORITY
    );
  }
  scheduleReconcile(servicesManager, extensionManager);
}

function enqueueStudyImages(displaySets, servicesManager, extensionManager) {
  let added = false;
  displaySets.forEach(ds => {
    if (ds.StudyInstanceUID !== selectedStudyUID) {
      return;
    }
    const imageIds = ds.imageIds || ds.images?.map(img => img.imageId) || [];
    imageIds.forEach(imageId => {
      if (!imageId || queuedImageIds.has(imageId)) {
        return;
      }
      queuedImageIds.add(imageId);
      pending.push({
        imageId,
        displaySetInstanceUID: ds.displaySetInstanceUID,
        studyUID: ds.StudyInstanceUID,
      });
      added = true;
    });
  });
  if (added) {
    reorderPending(servicesManager);
    pump(servicesManager, extensionManager);
  }
}

function selectStudy(studyUID, servicesManager, extensionManager) {
  if (!studyUID || studyUID === selectedStudyUID) {
    return;
  }
  selectedStudyUID = studyUID;
  // Descarta a fila do exame anterior; o que não foi baixado pode voltar depois.
  pending.forEach(({ imageId }) => queuedImageIds.delete(imageId));
  pending = [];
  enqueueStudyImages(
    servicesManager.services.displaySetService.getActiveDisplaySets(),
    servicesManager,
    extensionManager
  );
}

function activeViewportDisplaySet(servicesManager) {
  const { viewportGridService, displaySetService } = servicesManager.services;
  const { activeViewportId, viewports } = viewportGridService.getState();
  const uid = viewports?.get(activeViewportId)?.displaySetInstanceUIDs?.[0];
  return uid ? displaySetService.getDisplaySetByUID(uid) : null;
}

export default {
  id: 'clinux-dicomjson',
  preRegistration({ servicesManager, extensionManager }) {
    const { displaySetService, viewportGridService } = servicesManager.services;

    displaySetService.subscribe(
      displaySetService.EVENTS.DISPLAY_SETS_ADDED,
      ({ displaySetsAdded }) => {
        const added = displaySetsAdded || [];
        // Estudo ainda não selecionado: o primário na abertura; depois, o aberto pelo histórico.
        const first = added.find(
          ds => ds.StudyInstanceUID && !queuedStudies.has(ds.StudyInstanceUID)
        );
        added.forEach(ds => ds.StudyInstanceUID && queuedStudies.add(ds.StudyInstanceUID));
        if (!selectedStudyUID && primaryStudyUIDs.size) {
          selectedStudyUID = [...primaryStudyUIDs][0];
        } else if (first && !primaryStudyUIDs.has(first.StudyInstanceUID)) {
          selectStudy(first.StudyInstanceUID, servicesManager, extensionManager);
        }
        enqueueStudyImages(added, servicesManager, extensionManager);
      }
    );

    // Série/exame no viewport ativo mudou (clique na série, troca de viewport):
    // outro exame reinicia a pré-carga; outra série do mesmo exame só reordena a fila.
    const onViewportChange = () => {
      const displaySet = activeViewportDisplaySet(servicesManager);
      if (!displaySet) {
        return;
      }
      if (displaySet.StudyInstanceUID !== selectedStudyUID) {
        activeDisplaySetUID = displaySet.displaySetInstanceUID;
        selectStudy(displaySet.StudyInstanceUID, servicesManager, extensionManager);
        return;
      }
      if (displaySet.displaySetInstanceUID !== activeDisplaySetUID) {
        activeDisplaySetUID = displaySet.displaySetInstanceUID;
        reorderPending(servicesManager);
        pump(servicesManager, extensionManager);
      }
    };
    viewportGridService.subscribe(
      viewportGridService.EVENTS.ACTIVE_VIEWPORT_ID_CHANGED,
      onViewportChange
    );
    viewportGridService.subscribe(viewportGridService.EVENTS.GRID_STATE_CHANGED, onViewportChange);
  },
  getDataSourcesModule: () => [
    { name: 'clinuxdicomjson', type: 'jsonApi', createDataSource: createClinuxDicomJSONApi },
  ],
};

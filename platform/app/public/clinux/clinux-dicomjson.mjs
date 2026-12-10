/**
 * Extensão Clinux do data source dicomjson, carregada em tempo de execução
 * (window.config.extensions em config/clinux.js). Não altera o código do OHIF:
 * pega o dicomjson original pelo extensionManager e envolve dois métodos.
 *
 * Só o estudo primário entra no retrieve inicial (viewport/thumbs).
 * Os demais ficam no _store e aparecem no histórico via PatientID;
 * o clique no painel chama retrieve.series.metadata.
 */
const DICOMJSON_ORIGINAL = '@ohif/extension-default.dataSourcesModule.dicomjson';
const CORNERSTONE_COMMON = '@ohif/extension-cornerstone.utilityModule.common';

// Estudos primários (os que o usuário abriu); o histórico não é pré-carregado.
const primaryStudyUIDs = new Set();
// imageIds já enfileirados, para não baixar duas vezes ao trocar de modo.
const queuedImageIds = new Set();
// Estudos que já tiveram displaySets criados (distingue o aberto pelo histórico).
const queuedStudies = new Set();

export function resolvePrimaryStudyUIDs(allUIDs, query) {
  if (!allUIDs?.length) {
    return allUIDs;
  }

  const requested = [];
  if (query?.getAll) {
    query.getAll('StudyInstanceUIDs').forEach(uid => {
      if (uid) {
        requested.push(uid);
      }
    });
  }
  const single = query?.get?.('StudyInstanceUID');
  if (single) {
    requested.push(single);
  }
  const csv = query?.get?.('StudyInstanceUIDs');
  if (csv && requested.length === 0) {
    csv.split(',').forEach(part => {
      const uid = part.trim();
      if (uid) {
        requested.push(uid);
      }
    });
  }

  const matched = requested.filter(uid => allUIDs.includes(uid));
  return matched.length ? matched : [allUIDs[0]];
}

function createClinuxDicomJSONApi(dicomJsonConfig, servicesManager, extensionManager) {
  const original = extensionManager.getModuleEntry(DICOMJSON_ORIGINAL);
  if (!original) {
    throw new Error(`Data source original não encontrado: ${DICOMJSON_ORIGINAL}`);
  }
  const api = original.createDataSource(dicomJsonConfig, servicesManager, extensionManager);
  const getStudyInstanceUIDs = api.getStudyInstanceUIDs;
  const retrieveSeriesMetadata = api.retrieve.series.metadata;

  return {
    ...api,
    getStudyInstanceUIDs: args => {
      const uids = resolvePrimaryStudyUIDs(getStudyInstanceUIDs(args), args?.query);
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
 * Pré-carga do exame selecionado: baixa todas as imagens de todas as séries dele.
 * Usa o pool 'prefetch' do Cornerstone (respeita maxNumRequests.prefetch) e o cache de imagens;
 * para se o cache encher, para não despejar o que já está lá.
 *
 * Exame selecionado = o do viewport ativo (ou o recém-aberto pelo histórico). Ao trocar,
 * a "geração" muda: o que ainda estava na fila do exame anterior é descartado ao ser
 * chamado (sem esvaziar o pool, que também serve ao próprio OHIF) e o novo exame recomeça.
 */
let selectedStudyUID = null;
let generation = 0;

function getCornerstone(extensionManager) {
  const common = extensionManager.getModuleEntry(CORNERSTONE_COMMON);
  const cs = common?.exports?.getCornerstoneLibraries?.()?.cornerstone;
  return cs?.imageLoadPoolManager && cs?.imageLoader && cs?.cache ? cs : null;
}

function enqueueStudyImages(displaySets, extensionManager) {
  const cs = getCornerstone(extensionManager);
  if (!cs) {
    return;
  }
  const myGeneration = generation;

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
      cs.imageLoadPoolManager.addRequest(
        async () => {
          if (myGeneration !== generation) {
            queuedImageIds.delete(imageId); // exame trocado: descarta e permite voltar depois
            return;
          }
          if (cs.cache.getCacheSize() >= cs.cache.getMaxCacheSize() * 0.9) {
            return; // cache quase cheio: não despeja imagens já carregadas
          }
          try {
            await cs.imageLoader.loadAndCacheImage(imageId);
          } catch (e) {
            queuedImageIds.delete(imageId); // permite nova tentativa
          }
        },
        'prefetch',
        { imageId },
        10 // prioridade baixa: leitura/rolagem do usuário passa na frente
      );
    });
  });
}

function selectStudy(studyUID, servicesManager, extensionManager) {
  if (!studyUID || studyUID === selectedStudyUID) {
    return;
  }
  selectedStudyUID = studyUID;
  generation += 1; // interrompe a sequência do exame anterior
  enqueueStudyImages(servicesManager.services.displaySetService.getActiveDisplaySets(), extensionManager);
}

function studyOfActiveViewport(servicesManager) {
  const { viewportGridService, displaySetService } = servicesManager.services;
  const { activeViewportId, viewports } = viewportGridService.getState();
  const uid = viewports?.get(activeViewportId)?.displaySetInstanceUIDs?.[0];
  return uid ? displaySetService.getDisplaySetByUID(uid)?.StudyInstanceUID : null;
}

export default {
  id: 'clinux-dicomjson',
  preRegistration({ servicesManager, extensionManager }) {
    const { displaySetService, viewportGridService } = servicesManager.services;

    displaySetService.subscribe(displaySetService.EVENTS.DISPLAY_SETS_ADDED, ({ displaySetsAdded }) => {
      const added = displaySetsAdded || [];
      // Estudo ainda não selecionado: o primário na abertura; depois, o aberto pelo histórico.
      const first = added.find(ds => ds.StudyInstanceUID && !queuedStudies.has(ds.StudyInstanceUID));
      added.forEach(ds => ds.StudyInstanceUID && queuedStudies.add(ds.StudyInstanceUID));
      if (!selectedStudyUID && primaryStudyUIDs.size) {
        selectedStudyUID = [...primaryStudyUIDs][0];
      } else if (first && !primaryStudyUIDs.has(first.StudyInstanceUID)) {
        selectStudy(first.StudyInstanceUID, servicesManager, extensionManager);
      }
      enqueueStudyImages(added, extensionManager);
    });

    // Alternar entre exames pelo viewport ativo: reinicia a pré-carga no exame selecionado.
    const onViewportChange = () =>
      selectStudy(studyOfActiveViewport(servicesManager), servicesManager, extensionManager);
    viewportGridService.subscribe(viewportGridService.EVENTS.ACTIVE_VIEWPORT_ID_CHANGED, onViewportChange);
    viewportGridService.subscribe(viewportGridService.EVENTS.GRID_STATE_CHANGED, onViewportChange);
  },
  getDataSourcesModule: () => [
    { name: 'clinuxdicomjson', type: 'jsonApi', createDataSource: createClinuxDicomJSONApi },
  ],
};

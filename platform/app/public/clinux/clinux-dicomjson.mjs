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
    getStudyInstanceUIDs: args => resolvePrimaryStudyUIDs(getStudyInstanceUIDs(args), args?.query),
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

export default {
  id: 'clinux-dicomjson',
  getDataSourcesModule: () => [
    { name: 'clinuxdicomjson', type: 'jsonApi', createDataSource: createClinuxDicomJSONApi },
  ],
};

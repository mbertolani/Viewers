/** @type {AppTypes.Config} */

// Local development configuration.
//
// This is the default config for the dev server (`pnpm run dev`, `dev:fast`,
// `start`). It is intentionally kept at parity with config/netlify.js (the
// public demo deploy): every data source is enabled, the `?customization=` URL
// feature is ON via `customizationUrlPrefixes`, and the same startup
// `customizationService` modules are loaded — so the whole app, including
// customizations, can be exercised locally exactly as it runs on the demo.
// The locked-down config/default.js is what a plain production build emits
// instead.
// Interface mobile (Genesis): `?mobile=1|true` força, `?mobile=0|false` desliga;
// sem o parâmetro, detecta o aparelho. Mesma regra de
// extensions/clinux-mobile/src/utils/isMobile.ts — mantenha as duas iguais.
// Build gerado com CACHE_BUST=true: o index.html carrega este arquivo como
// app-config.js?v=<BUILD_ID>. Repassamos o mesmo ?v= aos arquivos da Clinux,
// que têm nome fixo, para o navegador não reaproveitar a versão anterior.
const clinuxAssetQuery = (function () {
  try {
    const v = new URL(document.currentScript.src).searchParams.get('v');
    return v ? '?v=' + encodeURIComponent(v) : '';
  } catch (e) {
    return '';
  }
})();

const clinuxIsMobile = (function () {
  try {
    const param = (new URLSearchParams(window.location.search).get('mobile') || '').toLowerCase();
    if (param === '1' || param === 'true') {
      return true;
    }
    if (param === '0' || param === 'false') {
      return false;
    }
    const ua = (navigator.userAgent || navigator.vendor || '').toLowerCase();
    const isTouch = 'ontouchstart' in window;
    const isCoarse = !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const smallScreen = Math.min(window.innerWidth, window.innerHeight) <= 820;
    const uaMobile = /android|iphone|ipad|ipod|windows phone|blackberry/.test(ua);
    return uaMobile || isCoarse || (isTouch && smallScreen);
  } catch (e) {
    return false;
  }
})();

window.config = {
  name: 'config/clinux.js',
  routerBasename: null,
  whiteLabeling: {
    createLogoComponentFn: function (React) {
      return React.createElement(
        'a',
        {
          target: '_self',
          rel: 'noopener noreferrer',
          className: 'flex items-center',
          href: '/',
        },
        React.createElement('img', {
          src: '/clinux/genesis.png' + clinuxAssetQuery,
          alt: 'Genesis',
          className: 'h-8 w-auto',
        })
      );
    },
  },
  // No mobile, o modo "viewer" (longitudinal) usa o layout e o hanging protocol
  // de @clinux/clinux-mobile. A URL /viewer/... continua a mesma.
  modesConfiguration: clinuxIsMobile
    ? {
        '@ohif/mode-longitudinal': {
          hangingProtocol: { $set: 'mobile' },
          routes: {
            0: {
              layoutInstance: {
                id: { $set: '@clinux/clinux-mobile.layoutTemplateModule.mobileViewerLayout' },
              },
            },
          },
        },
      }
    : {},
  // Clinux: data source dicomjson estendido, carregado em tempo de execução
  // (sem alterar o código do OHIF). Ver public/clinux/clinux-dicomjson.mjs.
  extensions: [
    {
      packageName: 'clinux-dicomjson',
      importPath: '/clinux/clinux-dicomjson.mjs' + clinuxAssetQuery,
    },
  ],
  modes: [],
  customizationService: {
    // A `?customization=gpu/<preset>` URL module applies after this block, so it wins.
    bootstrap: { 'cornerstone.gpuSettingsPreset': 'medium' },
    global: [
      '@ohif/extension-default.customizationModule.theme',
      // Hora no overlay e botão Capture copiando a imagem (desktop e mobile).
      '@clinux/clinux-mobile.customizationModule.clinux',
    ],
  },

  // URL-driven customizations (?customization=). The `default` prefix (no
  // slashes) is used for values without a leading slash; every other prefix
  // must start AND end with a slash and matches the leading `/segment/` of the
  // value. Files are fetched and parsed as JSONC data — never executed.
  // e.g. ?customization=tools/ctPresets  ->  ./customizations/tools/ctPresets.jsonc
  customizationUrlPrefixes: {
    default: './customizations/',
  },

  // Clinux: abre só por /viewer/dicomjson?url=; a worklist do dicomjson exige url
  showStudyList: false,
  // Clinux: sem o aviso "for investigational use only" (Confirm and hide)
  investigationalUseDialog: { option: 'never' },
  // Clinux: nome/ID/sexo/nascimento do paciente já abertos no cabeçalho (desktop)
  showPatientInfo: 'visible',
  // some windows systems have issues with more than 3 web workers
  maxNumberOfWebWorkers: 3,
  // below flag is for performance reasons, but it might not work for all servers
  showWarningMessageForCrossOrigin: true,
  showCPUFallbackMessage: true,
  showLoadingIndicator: true,
  experimentalStudyBrowserSort: false,
  strictZSpacingForVolumeViewport: true,
  // Lossy downsampling for the tests and the deploy previews. `final` reduces
  // a volume texture to fit the `cornerstone.gpuSettingsPreset` above.
  // config/default.js keeps final downsampling off.
  lossyDownsampling: { final: true },
  groupEnabledModesFirst: true,
  allowMultiSelectExport: false,
  maxNumRequests: {
    interaction: 100,
    thumbnail: 5,
    // Prefetch number is dependent on the http protocol. For http 2 or
    // above, the number of requests can be go a lot higher.
    prefetch: 25,
  },
  showErrorDetails: 'always', // 'always', 'dev', 'production'
  // filterQueryParam: false,
  // Defines multi-monitor layouts
  multimonitor: [
    {
      id: 'split',
      test: ({ multimonitor }) => multimonitor === 'split',
      screens: [
        {
          id: 'ohif0',
          screen: null,
          location: {
            screen: 0,
            width: 0.5,
            height: 1,
            left: 0,
            top: 0,
          },
          options: 'location=no,menubar=no,scrollbars=no,status=no,titlebar=no',
        },
        {
          id: 'ohif1',
          screen: null,
          location: {
            width: 0.5,
            height: 1,
            left: 0.5,
            top: 0,
          },
          options: 'location=no,menubar=no,scrollbars=no,status=no,titlebar=no',
        },
      ],
    },

    {
      id: '2',
      test: ({ multimonitor }) => multimonitor === '2',
      screens: [
        {
          id: 'ohif0',
          screen: 0,
          location: {
            width: 1,
            height: 1,
            left: 0,
            top: 0,
          },
          options: 'fullscreen=yes,location=no,menubar=no,scrollbars=no,status=no,titlebar=no',
        },
        {
          id: 'ohif1',
          screen: 1,
          location: {
            width: 1,
            height: 1,
            left: 0,
            top: 0,
          },
          options: 'fullscreen=yes,location=no,menubar=no,scrollbars=no,status=no,titlebar=no',
        },
      ],
    },
  ],
  defaultDataSourceName: 'ohif',
  /* Dynamic config allows user to pass "configUrl" query string this allows to load config without recompiling application. `origins` (preferred) and/or an ANCHORED `regex` pin the valid configuration sources — at least one is required, an unanchored regex is refused. */
  // dangerouslyUseDynamicConfig: {
  //   enabled: true,
  //   origins: ['http://localhost:3000'],
  // },
  dataSources: [
    {
      namespace: '@ohif/extension-default.dataSourcesModule.dicomweb',
      sourceName: 'ohif',
      configuration: {
        friendlyName: 'AWS S3 Static wado server',
        name: 'aws',
        wadoUriRoot: 'https://d14fa38qiwhyfd.cloudfront.net/dicomweb',
        qidoRoot: 'https://d14fa38qiwhyfd.cloudfront.net/dicomweb',
        wadoRoot: 'https://d14fa38qiwhyfd.cloudfront.net/dicomweb',
        imageRendering: 'wadors',
        thumbnailRendering: 'thumbnail',
        thumbnailRequestStrategy: 'fetch',
        enableStudyLazyLoad: true,
        supportsFuzzyMatching: false,
        supportsWildcard: true,
        staticWado: true,
        singlepart: 'bulkdata,video',
        bulkDataURI: {
          enabled: true,
          relativeResolution: 'studies',
          transform: url => url.replace('/pixeldata.mp4', '/rendered'),
        },
        omitQuotationForMultipartRequest: true,
      },
    },

    {
      namespace: '@ohif/extension-default.dataSourcesModule.dicomweb',
      sourceName: 'ohif2',
      configuration: {
        friendlyName: 'AWS S3 Static wado secondary server',
        name: 'aws',
        wadoUriRoot: 'https://dd14fa38qiwhyfd.cloudfront.net/dicomweb',
        qidoRoot: 'https://dd14fa38qiwhyfd.cloudfront.net/dicomweb',
        wadoRoot: 'https://dd14fa38qiwhyfd.cloudfront.net/dicomweb',
        supportsReject: false,
        imageRendering: 'wadors',
        thumbnailRendering: 'wadors',
        enableStudyLazyLoad: true,
        supportsFuzzyMatching: false,
        supportsWildcard: true,
        staticWado: true,
        singlepart: 'bulkdata,video',
        bulkDataURI: {
          enabled: true,
          relativeResolution: 'studies',
        },
        omitQuotationForMultipartRequest: true,
      },
    },
    {
      namespace: '@ohif/extension-default.dataSourcesModule.dicomweb',
      sourceName: 'ohif3',
      configuration: {
        friendlyName: 'AWS S3 Static wado secondary server',
        name: 'aws',
        wadoUriRoot: 'https://d3t6nz73ql33tx.cloudfront.net/dicomweb',
        qidoRoot: 'https://d3t6nz73ql33tx.cloudfront.net/dicomweb',
        wadoRoot: 'https://d3t6nz73ql33tx.cloudfront.net/dicomweb',
        supportsReject: false,
        imageRendering: 'wadors',
        thumbnailRendering: 'wadors',
        enableStudyLazyLoad: true,
        supportsFuzzyMatching: false,
        supportsWildcard: true,
        staticWado: true,
        singlepart: 'bulkdata,video',
        bulkDataURI: {
          enabled: true,
          relativeResolution: 'studies',
        },
        omitQuotationForMultipartRequest: true,
      },
    },

    {
      namespace: '@ohif/extension-default.dataSourcesModule.dicomweb',
      sourceName: 'local5000',
      configuration: {
        friendlyName: 'Static WADO Local Data',
        name: 'DCM4CHEE',
        qidoRoot: 'http://localhost:5000/dicomweb',
        wadoRoot: 'http://localhost:5000/dicomweb',
        supportsReject: true,
        supportsStow: true,
        imageRendering: 'wadors',
        thumbnailRendering: 'wadors',
        enableStudyLazyLoad: true,
        supportsFuzzyMatching: false,
        supportsWildcard: true,
        staticWado: true,
        singlepart: 'video',
        bulkDataURI: {
          enabled: true,
          relativeResolution: 'studies',
        },
      },
    },
    {
      namespace: '@ohif/extension-default.dataSourcesModule.dicomweb',
      sourceName: 'orthanc',
      configuration: {
        friendlyName: 'local Orthanc DICOMWeb Server',
        name: 'DCM4CHEE',
        wadoUriRoot: 'http://localhost/pacs/dicom-web',
        qidoRoot: 'http://localhost/pacs/dicom-web',
        wadoRoot: 'http://localhost/pacs/dicom-web',
        supportsReject: true,
        dicomUploadEnabled: true,
        imageRendering: 'wadors',
        thumbnailRendering: 'wadors',
        enableStudyLazyLoad: true,
        supportsFuzzyMatching: true,
        supportsWildcard: true,
        omitQuotationForMultipartRequest: true,
        bulkDataURI: {
          enabled: true,
        },
      },
    },

    {
      namespace: '@ohif/extension-default.dataSourcesModule.dicomwebproxy',
      sourceName: 'dicomwebproxy',
      configuration: {
        friendlyName: 'dicomweb delegating proxy',
        name: 'dicomwebproxy',
      },
    },
    {
      namespace: 'clinux-dicomjson.dataSourcesModule.clinuxdicomjson',
      sourceName: 'dicomjson',
      configuration: {
        friendlyName: 'dicom json',
        name: 'json',
      },
    },
    {
      namespace: '@ohif/extension-default.dataSourcesModule.dicomlocal',
      sourceName: 'dicomlocal',
      configuration: {
        friendlyName: 'dicom local',
      },
    },
  ],
  httpErrorHandler: error => {
    // This is 429 when rejected from the public idc sandbox too often.
    console.warn(error.status);

    // Could use services manager here to bring up a dialog/modal if needed.
    console.warn('test, navigate to https://ohif.org/');
  },
};

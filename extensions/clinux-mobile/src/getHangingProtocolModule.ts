/**
 * Hanging protocol mobile: um único viewport (1x1), para que vários estudos/séries
 * não sejam distribuídos em viewports separados numa tela pequena. Prefere a série
 * indicada na URL e, sem ela, a primeira série com imagens.
 *
 * Registrado como `@clinux/clinux-mobile.hangingProtocolModule.mobile` com id
 * `mobile`; o config/clinux.js o seleciona via modesConfiguration quando o
 * aparelho é mobile.
 */
const hpMobile = {
  id: 'mobile',
  locked: true,
  name: 'Mobile Single Viewport',
  createdDate: '2025-10-06T00:00:00.000Z',
  modifiedDate: '2026-12-19T00:00:00.000Z',
  availableTo: {},
  editableBy: {},
  protocolMatchingRules: [],
  toolGroupIds: ['default'],
  numberOfPriorsReferenced: 0,
  defaultViewport: {
    viewportOptions: {
      viewportType: 'stack',
      toolGroupId: 'default',
      allowUnmatchedView: true,
    },
    displaySets: [
      {
        id: 'mobileDisplaySetId',
        matchedDisplaySetsIndex: -1,
      },
    ],
  },
  displaySetSelectors: {
    mobileDisplaySetId: {
      seriesMatchingRules: [
        {
          weight: 10,
          attribute: 'numImageFrames',
          constraint: {
            greaterThan: { value: 0 },
          },
        },
        {
          attribute: 'isDisplaySetFromUrl',
          weight: 20,
          constraint: {
            equals: true,
          },
        },
      ],
    },
  },
  stages: [
    {
      name: 'mobile-single',
      viewportStructure: {
        layoutType: 'grid',
        properties: {
          rows: 1,
          columns: 1,
        },
      },
      viewports: [
        {
          viewportOptions: {
            viewportType: 'stack',
            viewportId: 'mobile-viewport',
            toolGroupId: 'default',
            allowUnmatchedView: true,
            initialImageOptions: {
              custom: 'sopInstanceLocation',
            },
          },
          displaySets: [
            {
              id: 'mobileDisplaySetId',
            },
          ],
        },
      ],
    },
  ],
};

export default function getHangingProtocolModule() {
  return [
    {
      name: hpMobile.id,
      protocol: hpMobile,
    },
  ];
}

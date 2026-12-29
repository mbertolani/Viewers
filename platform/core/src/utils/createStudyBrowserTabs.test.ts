import { createStudyBrowserTabs } from './createStudyBrowserTabs';
import { sortCriteriaFor as mockSortCriteriaFor } from '../services/DisplaySetService/DisplaySetService';

const mockDisplaySets = [
  { displaySetInstanceUID: 'ds-2', StudyInstanceUID: 'study', SeriesNumber: 2 },
  { displaySetInstanceUID: 'ds-1', StudyInstanceUID: 'study', SeriesNumber: 1 },
  { displaySetInstanceUID: 'ds-3', StudyInstanceUID: 'study', SeriesNumber: 3 },
];

let mockDisplaySetSort = null;
// The default series order, deliberately not the series number order.
const mockDefaultOrder = (a, b) =>
  a.displaySetInstanceUID === 'ds-2' ? -1 : b.displaySetInstanceUID === 'ds-2' ? 1 : 0;

const displaySetService = {
  getDisplaySetByUID: uid => mockDisplaySets.find(ds => ds.displaySetInstanceUID === uid),
  getSortCriteria: () => mockSortCriteriaFor(mockDisplaySetSort, mockDefaultOrder),
};

const seriesNumbersShown = (displaySets = mockDisplaySets) =>
  createStudyBrowserTabs(
    ['study'],
    [{ studyInstanceUid: 'study' }],
    [...displaySets],
    undefined,
    displaySetService
  )[0].studies[0].displaySets.map(ds => ds.SeriesNumber);

const bySeriesNumber = (a, b) => a.SeriesNumber - b.SeriesNumber;

describe('createStudyBrowserTabs study order', () => {
  const studyUIDsShown = (studies, tab = 'all') =>
    createStudyBrowserTabs(['b'], studies, [], undefined, displaySetService)
      .find(t => t.name === tab)
      .studies.map(s => s.studyInstanceUid);

  it('puts the newest study first, using the time to order studies of the same day', () => {
    const studies = [
      { studyInstanceUid: 'a', date: '19-Dec-2026 07:51', dateTimeKey: '20261219075100' },
      { studyInstanceUid: 'b', date: '19-Dec-2026 23:26', dateTimeKey: '20261219232600' },
      { studyInstanceUid: 'c', date: '17-Dec-2026 08:45', dateTimeKey: '20261217084500' },
      { studyInstanceUid: 'd', date: '19-Dec-2026 10:50', dateTimeKey: '20261219105000' },
    ];
    expect(studyUIDsShown(studies)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('does not depend on Date.parse of the displayed date (NaN in Safari)', () => {
    const parse = Date.parse;
    Date.parse = () => NaN;
    try {
      const studies = [
        { studyInstanceUid: 'a', date: 'x', dateTimeKey: '20260601000000' },
        { studyInstanceUid: 'b', date: 'y', dateTimeKey: '20261219000000' },
      ];
      expect(studyUIDsShown(studies)).toEqual(['b', 'a']);
      expect(studyUIDsShown(studies, 'recent')).toEqual(['b', 'a']);
    } finally {
      Date.parse = parse;
    }
  });

  it('keeps studies without a date last and still orders by the displayed date without a key', () => {
    const studies = [
      { studyInstanceUid: 'a', date: '' },
      { studyInstanceUid: 'c', date: '2024-01-01' },
      { studyInstanceUid: 'b', date: '2026-12-19' },
    ];
    expect(studyUIDsShown(studies)).toEqual(['b', 'c', 'a']);
  });
});

describe('createStudyBrowserTabs', () => {
  afterEach(() => {
    mockDisplaySetSort = null;
  });

  it('uses the default series order while no sort has been picked', () => {
    expect(seriesNumbersShown()[0]).toBe(2);
  });

  it('shows the series in the sort picked in the study browser', () => {
    mockDisplaySetSort = { sortFn: bySeriesNumber, direction: 'ascending' };
    expect(seriesNumbersShown()).toEqual([1, 2, 3]);
  });

  it('reverses the picked sort when the direction is descending', () => {
    mockDisplaySetSort = { sortFn: bySeriesNumber, direction: 'descending' };
    expect(seriesNumbersShown()).toEqual([3, 2, 1]);
  });

  it('keeps the default order for ties in both directions, as for the display sets of one split series', () => {
    const sameSeries = () => 0;
    for (const direction of ['ascending', 'descending']) {
      mockDisplaySetSort = { sortFn: sameSeries, direction };
      expect(seriesNumbersShown()[0]).toBe(2);
      expect(seriesNumbersShown([...mockDisplaySets].reverse())[0]).toBe(2);
    }
  });
});

import i18n from 'i18next';

/**
 * Tab properties that drive which tab group is used for thumbnail display.
 */
export type TabProp = {
  name: string;
  label: string;
  studies: any[];
};

/**
 * Collection of tab properties with studies presorted depending on tab mod.
 * This is used in deciding what thumbnails to show.
 */
export type TabsProps = TabProp[];

/**
 * Study time in ms, NaN when unknown. Prefers `dateTimeKey` (YYYYMMDDHHMMSS,
 * includes the time and parses the same in every browser) over the displayed
 * `date`, which is localized - Date.parse('19-Dec-2026') is NaN in Safari.
 */
function studyTimestamp(study): number {
  const key = study?.dateTimeKey;
  if (typeof key === 'string' && /^\d{8}/.test(key)) {
    const n = (from: number, to: number) => Number(key.slice(from, to) || 0);
    return Date.UTC(n(0, 4), n(4, 6) - 1, n(6, 8), n(8, 10), n(10, 12), n(12, 14));
  }
  return study?.date ? Date.parse(study.date) : NaN;
}

/**
 *
 * @param {string[]} primaryStudyInstanceUIDs
 * @param {object[]} studyDisplayList
 * @param {string} studyDisplayList.studyInstanceUid
 * @param {string} studyDisplayList.date
 * @param {string} studyDisplayList.description
 * @param {string} studyDisplayList.modalities
 * @param {number} studyDisplayList.numInstances
 * @param {object[]} displaySets
 * @param {number} recentTimeframe - The number of milliseconds to consider a study recent
 * @param {object} displaySetService - Gives the display sets and the thumbnail tray order.
 * @returns {TabsProps} tabs - The prop object expected by the StudyBrowser component
 */

export function createStudyBrowserTabs(
  primaryStudyInstanceUIDs,
  studyDisplayList,
  displaySets,
  recentTimeframeMS = 31536000000,
  displaySetService
): TabsProps {
  const primaryStudies = [];
  const allStudies = [];
  // The thumbnail tray order: the sort picked in the study browser, or the default order.
  const sortCriteria = displaySetService.getSortCriteria('thumbnailTray');

  studyDisplayList.forEach(study => {
    const displaySetsForStudy = displaySets.filter(
      ds => ds.StudyInstanceUID === study.studyInstanceUid
    );

    const sortedDisplaySets = displaySetsForStudy.sort((a, b) => {
      const displaySetA = displaySetService.getDisplaySetByUID(a.displaySetInstanceUID);
      const displaySetB = displaySetService.getDisplaySetByUID(b.displaySetInstanceUID);
      return sortCriteria(displaySetA, displaySetB);
    });

    // return displaySetA.SeriesInstanceUID.localeCompare(displaySetB.SeriesInstanceUID);

    const tabStudy = Object.assign({}, study, {
      displaySets: sortedDisplaySets,
    });

    if (primaryStudyInstanceUIDs.includes(study.studyInstanceUid)) {
      primaryStudies.push(tabStudy);
    }
    allStudies.push(tabStudy);
  });

  const primaryStudiesTimestamps = primaryStudies
    .map(studyTimestamp)
    .filter(timestamp => !Number.isNaN(timestamp));

  const recentStudies =
    primaryStudiesTimestamps.length > 0
      ? allStudies.filter(study => {
          const oldestPrimaryTimeStamp = Math.min(...primaryStudiesTimestamps);
          const studyTimeStamp = studyTimestamp(study);
          if (Number.isNaN(studyTimeStamp)) {
            return false;
          }
          return oldestPrimaryTimeStamp - studyTimeStamp < recentTimeframeMS;
        })
      : [];

  // Newest first; studies without a usable date go last.
  const _byDate = (studyA, studyB) => {
    const a = studyTimestamp(studyA);
    const b = studyTimestamp(studyB);
    return (Number.isNaN(b) ? -Infinity : b) - (Number.isNaN(a) ? -Infinity : a) || 0;
  };

  const tabs = [
    {
      name: 'primary',
      label: i18n.t('StudyBrowser:Primary'),
      studies: primaryStudies.sort(_byDate),
    },
    {
      name: 'recent',
      label: i18n.t('StudyBrowser:Recent'),
      studies: recentStudies.sort(_byDate),
    },
    {
      name: 'all',
      label: i18n.t('StudyBrowser:All'),
      studies: allStudies.sort(_byDate),
    },
  ];

  return tabs;
}

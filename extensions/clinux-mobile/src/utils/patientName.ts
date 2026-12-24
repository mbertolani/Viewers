import { utils } from '@ohif/core';

/**
 * Nome do paciente do exame no viewport ativo (ou, antes de o viewport ter
 * imagem, do primeiro exame carregado). Segue o exame exibido quando o usuário
 * abre outro estudo pelo histórico.
 */
export function currentPatientName(servicesManager): string {
  const { displaySetService, viewportGridService } = servicesManager.services;
  const { activeViewportId, viewports } = viewportGridService.getState();
  const activeUID = viewports?.get(activeViewportId)?.displaySetInstanceUIDs?.[0];
  const displaySet =
    (activeUID && displaySetService.getDisplaySetByUID(activeUID)) ||
    displaySetService.getActiveDisplaySets()[0];
  const instance = displaySet?.instances?.[0] || displaySet?.instance;
  if (!instance?.PatientName) {
    return '';
  }
  // Nome DICOM com "^" sobrando no fim (ex.: "NOME SOBRENOME^") vira "NOME SOBRENOME,".
  return String(utils.formatPN(instance.PatientName)).replace(/[\s,]+$/, '');
}

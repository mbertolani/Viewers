import React, { useEffect, useState } from 'react';
import { InvestigationalUseDialog, Icons } from '@ohif/ui-next';
import { HangingProtocolService, utils } from '@ohif/core';

const TOOL_BUTTONS = [
  { toolName: 'WindowLevel', icon: 'tool-window-level', title: 'Janela (W/L)' },
  { toolName: 'Pan', icon: 'tool-move', title: 'Mover' },
  { toolName: 'Zoom', icon: 'tool-zoom', title: 'Zoom' },
  { toolName: 'Length', icon: 'tool-length', title: 'Medida' },
  { toolName: 'StackScroll', icon: 'tool-stack-scroll', title: 'Rolar entre imagens' },
];

const INITIAL_TOOL = 'StackScroll';

/**
 * Nome do paciente do exame no viewport ativo (ou, antes de o viewport ter
 * imagem, do primeiro exame carregado). Segue o exame exibido quando o usuário
 * abre outro estudo pelo histórico.
 */
function currentPatientName(servicesManager): string {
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

/**
 * Layout da interface mobile (marca Genesis): barra superior translúcida com logo
 * e ferramentas de toque, faixa de thumbnails recolhível e um único viewport.
 *
 * Recebe as mesmas props que o viewerLayout do @ohif/extension-default, então o
 * modo só troca o id do layout (feito por modesConfiguration no config/clinux.js).
 */
function MobileViewerLayout({
  extensionManager,
  servicesManager,
  commandsManager,
  viewports,
  ViewportGridComp,
}: withAppTypes) {
  const appConfig = extensionManager.appConfig;
  const {
    panelService,
    hangingProtocolService,
    customizationService,
    viewportGridService,
    displaySetService,
  } = servicesManager.services;
  const [patientName, setPatientName] = useState(() => currentPatientName(servicesManager));

  const [showThumbnails, setShowThumbnails] = useState(true);
  const [activeTool, setActiveTool] = useState(INITIAL_TOOL);
  const [showLoadingIndicator, setShowLoadingIndicator] = useState(appConfig.showLoadingIndicator);
  const [leftPanel, setLeftPanel] = useState(() => panelService.getPanels('left')[0]);

  // Lido uma vez: um componente obtido a cada render seria recriado (e remontado).
  const [LoadingIndicatorProgress] = useState(
    () =>
      customizationService.getCustomization('ui.loadingIndicatorProgress') as
        | React.ComponentType<{ className?: string }>
        | undefined
  );

  const selectTool = (toolName: string) => {
    commandsManager.runCommand('setMobileTool', { toolName });
    setActiveTool(toolName);
  };

  // Sem rolagem na página: o viewport ocupa a tela inteira.
  useEffect(() => {
    document.body.classList.add('cm-no-scroll');
    return () => document.body.classList.remove('cm-no-scroll');
  }, []);

  // Quando o hanging protocol termina de distribuir as séries, os tool groups já
  // existem: tira o indicador de carga e liga a ferramenta inicial (rolar com 1 dedo).
  useEffect(() => {
    let initialToolApplied = false;
    const { unsubscribe } = hangingProtocolService.subscribe(
      HangingProtocolService.EVENTS.PROTOCOL_CHANGED,
      () => {
        setShowLoadingIndicator(false);
        if (!initialToolApplied) {
          initialToolApplied = true;
          commandsManager.runCommand('setMobileTool', { toolName: INITIAL_TOOL });
        }
      }
    );
    return () => unsubscribe();
  }, [hangingProtocolService, commandsManager]);

  // Nome do paciente: atualiza quando chegam séries e quando o viewport troca de exame.
  useEffect(() => {
    const update = () => setPatientName(currentPatientName(servicesManager));
    const subscriptions = [
      displaySetService.subscribe(displaySetService.EVENTS.DISPLAY_SETS_ADDED, update),
      viewportGridService.subscribe(viewportGridService.EVENTS.GRID_STATE_CHANGED, update),
      viewportGridService.subscribe(viewportGridService.EVENTS.ACTIVE_VIEWPORT_ID_CHANGED, update),
    ];
    update();
    return () => subscriptions.forEach(({ unsubscribe }) => unsubscribe());
  }, [servicesManager, displaySetService, viewportGridService]);

  useEffect(() => {
    const { unsubscribe } = panelService.subscribe(panelService.EVENTS.PANELS_CHANGED, () =>
      setLeftPanel(panelService.getPanels('left')[0])
    );
    return () => unsubscribe();
  }, [panelService]);

  /**
   * Toque simples na thumbnail abre a série (no desktop é duplo clique). Usa os
   * mesmos callbacks configurados para o duplo clique do study browser, então
   * respeita qualquer customização (ex.: aviso de medidas não salvas).
   */
  const onThumbnailAreaClick = async (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const thumbnail = target.closest<HTMLElement>('[id^="thumbnail-"]');
    if (!thumbnail) {
      return;
    }
    const innerControl = target.closest('button, [role="menuitem"]');
    if (innerControl && innerControl !== thumbnail && thumbnail.contains(innerControl)) {
      return; // menu da thumbnail, não abrir a série
    }

    const displaySetInstanceUID = thumbnail.id.slice('thumbnail-'.length);
    const { activeViewportId, isHangingProtocolLayout } = viewportGridService.getState();
    const customHandler = customizationService.getCustomization(
      'studyBrowser.thumbnailDoubleClickCallback'
    ) as { callbacks?: Array<(args: unknown) => (uid: string) => Promise<void>> };

    for (const callback of customHandler?.callbacks ?? []) {
      await callback({
        activeViewportId,
        commandsManager,
        servicesManager,
        isHangingProtocolLayout,
        appConfig,
      })(displaySetInstanceUID);
    }
  };

  const viewportComponents = viewports.map(viewportComponent => {
    const entry = extensionManager.getModuleEntry(viewportComponent.namespace);
    if (!entry?.component) {
      throw new Error(`${viewportComponent.namespace} não é um módulo de viewport válido.`);
    }
    return {
      component: entry.component,
      isReferenceViewable: entry.isReferenceViewable,
      displaySetsToDisplay: viewportComponent.displaySetsToDisplay,
    };
  });

  const LeftPanelContent = leftPanel?.content as React.ComponentType | undefined;

  return (
    <div className="cm-layout">
      <div className="cm-topbar">
        <div className="cm-brand">
          <img
            className="cm-brand-logo"
            src="/clinux/genesis.png"
            alt="Genesis"
          />
          <span
            className="cm-patient-name"
            title={patientName}
          >
            {patientName}
          </span>
        </div>
        <div className="cm-tools">
          <button
            type="button"
            className="cm-tool"
            onClick={() => setShowThumbnails(previous => !previous)}
            title={showThumbnails ? 'Ocultar séries' : 'Mostrar séries'}
          >
            <svg
              className={`cm-chevron ${showThumbnails ? 'cm-chevron-up' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {TOOL_BUTTONS.map(({ toolName, icon, title }) => (
            <button
              key={toolName}
              type="button"
              className={`cm-tool ${activeTool === toolName ? 'cm-tool-active' : ''}`}
              onClick={() => selectTool(toolName)}
              title={title}
            >
              <Icons.ByName
                name={icon}
                className="cm-tool-icon"
              />
            </button>
          ))}
          <button
            type="button"
            className="cm-tool"
            onClick={() => commandsManager.runCommand('copyViewportImageToClipboard')}
            title="Copiar imagem"
          >
            <Icons.ByName
              name="tool-capture"
              className="cm-tool-icon"
            />
          </button>
        </div>
      </div>

      {LeftPanelContent && (
        <div
          className={`cm-thumbnails ${showThumbnails ? '' : 'cm-thumbnails-hidden'}`}
          onClick={onThumbnailAreaClick}
        >
          <LeftPanelContent />
        </div>
      )}

      <div className="cm-viewport">
        {showLoadingIndicator && LoadingIndicatorProgress && (
          <LoadingIndicatorProgress className="h-full w-full bg-black" />
        )}
        <ViewportGridComp
          servicesManager={servicesManager}
          viewportComponents={viewportComponents}
          commandsManager={commandsManager}
        />
      </div>

      <InvestigationalUseDialog dialogConfiguration={appConfig?.investigationalUseDialog} />
    </div>
  );
}

export default MobileViewerLayout;

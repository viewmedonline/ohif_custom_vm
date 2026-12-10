import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { Button, Header, Icons, useModal } from '@ohif/ui-next';
import { useSystem } from '@ohif/core';
import { Toolbar } from '../Toolbar/Toolbar';
import HeaderPatientInfo from './HeaderPatientInfo';
import { PatientInfoVisibility } from './HeaderPatientInfo/HeaderPatientInfo';
import HeaderUndoRedo from './HeaderUndoRedo';
import { preserveQueryParameters } from '@ohif/app';
import { Types } from '@ohif/core';
import { useDental, ToothIcon } from './dental/DentalContext';
import { dentalEligibility } from './dental/loader';
import * as cornerstone from '@cornerstonejs/core';
import { confirmLeavingDentalViewer } from './dental/state';

function ViewerHeader({
  appConfig,
  toolbarStartX,
}: withAppTypes<{ appConfig: AppTypes.Config; toolbarStartX?: number }>) {
  const { servicesManager, extensionManager, commandsManager } = useSystem();
  const { customizationService } = servicesManager.services;
  const dental = useDental();
  const [dentalGate, setDentalGate] = useState({ eligible: false, reason: 'Selecciona una serie volumétrica compatible.' });
  useEffect(() => {
    const { viewportGridService: grid, displaySetService: sets } = servicesManager.services;
    const update = () => {
      const id = grid.getActiveViewportId();
      const uid = id && grid.getDisplaySetsUIDsForViewport(id)?.[0];
      setDentalGate(dentalEligibility(uid ? sets.getDisplaySetByUID(uid) : undefined, cornerstone));
    };
    const subscriptions = [grid.EVENTS.ACTIVE_VIEWPORT_ID_CHANGED, grid.EVENTS.GRID_STATE_CHANGED,
      grid.EVENTS.VIEWPORTS_READY].map(event => grid.subscribe(event, update));
    update();
    return () => subscriptions.forEach(s => s.unsubscribe());
  }, [servicesManager]);

  const navigate = useNavigate();
  const location = useLocation();

  const onClickReturnButton = () => {
    if (!confirmLeavingDentalViewer()) return;
    const { pathname } = location;
    const dataSourceIdx = pathname.indexOf('/', 1);

    const dataSourceName = pathname.substring(dataSourceIdx + 1);
    const existingDataSource = extensionManager.getDataSources(dataSourceName);

    const searchQuery = new URLSearchParams();
    if (dataSourceIdx !== -1 && existingDataSource) {
      searchQuery.append('datasources', pathname.substring(dataSourceIdx + 1));
    }
    preserveQueryParameters(searchQuery, customizationService);

    navigate({
      pathname: '/',
      search: decodeURIComponent(searchQuery.toString()),
    });
  };

  const { t } = useTranslation();
  const { show } = useModal();

  const AboutModal = customizationService.getCustomization(
    'ohif.aboutModal'
  ) as Types.MenuComponentCustomization;

  const AppearanceModal = customizationService.getCustomization(
    'ohif.appearanceModal'
  ) as Types.MenuComponentCustomization;

  const UserPreferencesModal = customizationService.getCustomization(
    'ohif.userPreferencesModal'
  ) as Types.MenuComponentCustomization;

  // Whatever fills the right side of the menu bar, in order: undo/redo then
  // patient info by default. Each item is rendered as a component, so it can
  // bring its own hooks, and reordering the list reorders the header.
  const rightSideItems =
    customizationService.getCustomization('ohif.headerRightSide')?.items ?? [];

  const menuOptions = [
    {
      title: AboutModal?.menuTitle ?? t('Header:About'),
      icon: 'info',
      onClick: () =>
        show({
          content: AboutModal,
          title: AboutModal?.title ?? t('AboutModal:About ViewMed'),
          containerClassName: AboutModal?.containerClassName ?? 'max-w-md',
        }),
    },
    {
      title: UserPreferencesModal.menuTitle ?? t('Header:Preferences'),
      icon: 'settings',
      onClick: () =>
        show({
          content: UserPreferencesModal,
          title: UserPreferencesModal.title ?? t('UserPreferencesModal:User preferences'),
          containerClassName:
            UserPreferencesModal?.containerClassName ?? 'flex max-w-4xl p-6 flex-col',
        }),
    },
  ];

  if (AppearanceModal) {
    menuOptions.splice(1, 0, {
      title: AppearanceModal.menuTitle ?? t('Header:Appearance'),
      icon: 'ColorChange',
      onClick: () =>
        show({
          content: AppearanceModal,
          title: AppearanceModal.title ?? t('AppearanceModal:Appearance'),
          containerClassName: AppearanceModal.containerClassName ?? 'max-w-md',
        }),
    });
  }

  if (appConfig.oidc) {
    menuOptions.push({
      title: t('Header:Logout'),
      icon: 'power-off',
      onClick: async () => {
        if (!confirmLeavingDentalViewer()) return;
        navigate(`/logout?redirect_uri=${encodeURIComponent(window.location.href)}`);
      },
    });
  }

  return (
    <Header
      menuOptions={menuOptions}
      isReturnEnabled={!!appConfig.showStudyList}
      onClickReturnButton={onClickReturnButton}
      WhiteLabeling={appConfig.whiteLabeling}
      toolbarStartX={toolbarStartX}
      Secondary={<Toolbar buttonSection="secondary" />}
      RightSide={[
        appConfig.showPatientInfo !== PatientInfoVisibility.DISABLED && (
          <HeaderPatientInfo key="patient-info" />
        ),
        ...rightSideItems
          .filter(Item => Item !== HeaderUndoRedo && Item !== HeaderPatientInfo)
          .map((Item, index) => (
            // The list is static per configuration, so the index is a stable key.
            <Item key={index} />
          )),
      ].filter(Boolean)}
      UndoRedo={
        <div className="text-primary flex items-center">
          {dental && <button
            type="button"
            data-cy="dental-toggle"
            aria-pressed={dental.open}
            title={dental.open ? 'Volver al visor general' : dentalGate.reason || 'Abrir herramientas dentales para la serie seleccionada'}
            disabled={!dental.open && !dentalGate.eligible}
            className="mx-2 flex min-h-[40px] shrink-0 items-center gap-2 rounded-md border border-teal-400 bg-teal-900 px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-300"
            onClick={() => dental.setOpen(!dental.open)}
          >
            <ToothIcon />
            <span>{dental.open ? 'Volver al visor general' : 'Visor odontológico'}</span>
          </button>}
          <Button
            variant="ghost"
            className="hover:bg-muted flex h-12 min-w-[52px] flex-col gap-0 px-1"
            aria-label={t('UserPreferencesModal:Undo', { defaultValue: 'Undo' })}
            onClick={() => {
              if (dental?.open) dental.undo?.();
              else commandsManager.run('undo');
            }}
          >
            <Icons.Undo className="h-6 w-6" />
            <span aria-hidden="true" className="text-[10px] leading-3">
              {t('UserPreferencesModal:Undo', { defaultValue: 'Undo' })}
            </span>
          </Button>
          <Button
            variant="ghost"
            className="hover:bg-muted flex h-12 min-w-[52px] flex-col gap-0 px-1"
            aria-label={t('UserPreferencesModal:Redo', { defaultValue: 'Redo' })}
            onClick={() => {
              if (dental?.open) dental.redo?.();
              else commandsManager.run('redo');
            }}
          >
            <Icons.Redo className="h-6 w-6" />
            <span aria-hidden="true" className="text-[10px] leading-3">
              {t('UserPreferencesModal:Redo', { defaultValue: 'Redo' })}
            </span>
          </Button>
        </div>
      }
    >
      <div className="flex items-center gap-2" style={dental?.open ? { visibility: 'hidden', pointerEvents: 'none' } : undefined} aria-hidden={dental?.open || undefined}>
        <Toolbar buttonSection="primary" />
      </div>
    </Header>
  );
}

export default ViewerHeader;

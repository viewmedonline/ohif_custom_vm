import React, { ReactNode } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  Icons,
  Button,
  ToolButton,
} from '../';
import { IconPresentationProvider } from '@ohif/ui-next';

import NavBar from '../NavBar';

// Todo: we should move this component to composition and remove props base

interface HeaderProps {
  children?: ReactNode;
  menuOptions: Array<{
    title: string;
    icon?: string;
    onClick: () => void;
  }>;
  isReturnEnabled?: boolean;
  onClickReturnButton?: () => void;
  isSticky?: boolean;
  WhiteLabeling?: {
    createLogoComponentFn?: (React: any, props: any) => ReactNode;
  };
  Secondary?: ReactNode;
  UndoRedo?: ReactNode;
  toolbarStartX?: number;
  /**
   * Ordered slots filling the right of the menu bar, ahead of the settings
   * menu — patient info, undo/redo, whatever a site puts there. Each is
   * followed by a separator, and a slot whose content renders nothing takes
   * its separator with it.
   */
  RightSide?: ReactNode[];
}

function Header({
  children,
  menuOptions,
  isReturnEnabled = true,
  onClickReturnButton,
  isSticky = false,
  WhiteLabeling,
  RightSide = [],
  UndoRedo,
  Secondary,
  toolbarStartX,
  ...props
}: HeaderProps): ReactNode {
  const { t } = useTranslation();
  const aligned = toolbarStartX !== undefined;
  const stackOnDesktop = aligned && toolbarStartX < 200;
  // NavBar has a four-pixel horizontal inset; the viewport edge is measured from the window.
  const toolbarInset = Math.max(0, (toolbarStartX ?? 0) - 4);
  const onClickReturn = () => {
    if (isReturnEnabled && onClickReturnButton) {
      onClickReturnButton();
    }
  };

  return (
    <IconPresentationProvider
      size="large"
      IconContainer={ToolButton}
    >
      <NavBar
        isSticky={isSticky}
        {...props}
      >
        <div className={classNames(
          'relative flex min-h-[48px] flex-wrap items-center justify-between gap-x-2',
          aligned && !stackOnDesktop && 'xl:justify-end'
        )}>
          <div className={classNames(
            'flex h-12 shrink-0 items-center',
            aligned && !stackOnDesktop && 'xl:absolute xl:left-0 xl:top-1/2 xl:-translate-y-1/2'
          )}>
            <div
              className={classNames(
                'mr-3 inline-flex items-center',
                isReturnEnabled && 'cursor-pointer'
              )}
              onClick={onClickReturn}
              data-cy="return-to-work-list"
            >
              {isReturnEnabled && <Icons.ArrowLeft className="text-primary ml-1 h-7 w-7" />}
              <div className="ml-1">
                {WhiteLabeling?.createLogoComponentFn?.(React, props) || <Icons.OHIFLogo />}
              </div>
            </div>
            {Secondary && <div className="flex shrink-0 items-center">{Secondary}</div>}
          </div>
          <div
            data-cy="viewer-toolbar-scroll"
            className={classNames(
              'order-last min-w-0 overflow-x-auto overflow-y-hidden',
              aligned ? !stackOnDesktop && 'xl:flex-1' : 'xl:w-auto xl:flex-1',
              !stackOnDesktop && 'xl:order-none'
            )}
            style={aligned ? {
              marginLeft: toolbarInset,
              width: `calc(100% - ${toolbarInset}px)`,
            } : undefined}
          >
            <div className="flex w-max min-h-14 items-center gap-2">{children}</div>
          </div>
          <div className="flex h-12 shrink-0 select-none items-center">
            {UndoRedo && (
              <div className="after:border-muted flex items-center empty:hidden after:mx-1.5 after:h-[25px] after:border-r after:content-['']">
                {UndoRedo}
              </div>
            )}
            {RightSide.map((item, index) => (
              // The separator is an `::after` so that `empty:hidden` can drop
              // the whole slot — separator included — when the item rendered
              // nothing (e.g. patient info with `showPatientInfo: 'disabled'`).
              <div
                key={index}
                className="after:border-muted flex items-center empty:hidden after:mx-1.5 after:h-[25px] after:border-r after:content-['']"
              >
                {item}
              </div>
            ))}
            <div className="flex-shrink-0">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-primary hover:bg-muted flex h-12 min-w-[52px] flex-col gap-0 px-1"
                    aria-label={t('Header:Options')}
                  >
                    <Icons.GearSettings className="h-6 w-6" />
                    <span aria-hidden="true" className="text-[10px] leading-3">
                      {t('Header:Options')}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {menuOptions.map((option, index) => {
                    const IconComponent = option.icon
                      ? Icons[option.icon as keyof typeof Icons]
                      : null;
                    return (
                      <DropdownMenuItem
                        key={index}
                        onSelect={option.onClick}
                        className="flex items-center gap-2 py-2"
                      >
                        {IconComponent && (
                          <span className="flex h-4 w-4 items-center justify-center">
                            <Icons.ByName name={option.icon} />
                          </span>
                        )}
                        <span className="flex-1">{option.title}</span>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>
      </NavBar>
    </IconPresentationProvider>
  );
}

export default Header;

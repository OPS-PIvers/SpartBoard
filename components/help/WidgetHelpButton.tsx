import React, { useEffect, useRef, useState } from 'react';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import { useTranslation } from 'react-i18next';
import { BookOpen, CircleHelp, Footprints } from 'lucide-react';
import type { WidgetData } from '@/types';
import type { HelpResourceItem } from '@/types/helpCenter';
import { IconButton } from '@/components/common/IconButton';
import { tourAttr } from '@/config/tourAnchors';
import { requestOpenHelp } from './helpCenterState';
import { preloadLiveTourRunner } from '@/components/tours/liveTourRunnerLoader';
import { requestStartTour } from '@/components/tours/tourState';
import { useLiveTourSet } from '@/components/tours/useTourOffers';

interface WidgetHelpButtonProps {
  widget: Pick<WidgetData, 'id' | 'type'>;
  helpItems: readonly HelpResourceItem[];
  onClose: () => void;
  className?: string;
}

export const WidgetHelpButton: React.FC<WidgetHelpButtonProps> = ({
  widget,
  helpItems,
  onClose,
  className,
}) => {
  const { t } = useTranslation();
  const liveSetId = useLiveTourSet(helpItems);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  const toggleMenu = () => {
    preloadLiveTourRunner();
    setOpen((v) => !v);
  };

  const openGuides = () => {
    requestOpenHelp({ tab: 'guides', widgetType: widget.type });
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <IconButton
        onClick={() => (liveSetId ? toggleMenu() : openGuides())}
        icon={<CircleHelp className="w-4 h-4" />}
        label={t('helpCenter.widgetHelp')}
        {...tourAttr('settings.help', widget.id, widget.type)}
        title={t('helpCenter.widgetHelp')}
        aria-haspopup={liveSetId ? 'menu' : undefined}
        aria-expanded={liveSetId ? open : undefined}
        variant="ghost"
        size="sm"
        shape="square"
        className={className}
      />
      {open && liveSetId && (
        <MenuPanel
          aria-label={t('helpCenter.widgetHelp')}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setOpen(false);
          }}
          className="absolute right-0 top-full z-10 mt-1 w-48"
        >
          <MenuRow
            ref={firstItemRef}
            icon={Footprints}
            label={t('tours.showMeLive')}
            onClick={() => {
              setOpen(false);
              requestStartTour({ setId: liveSetId });
              onClose();
            }}
            {...tourAttr(
              'settings.help-menu.show-live',
              widget.id,
              widget.type
            )}
          />
          <MenuRow
            icon={BookOpen}
            label={t('tours.openGuides')}
            onClick={openGuides}
            {...tourAttr(
              'settings.help-menu.open-guides',
              widget.id,
              widget.type
            )}
          />
        </MenuPanel>
      )}
    </div>
  );
};

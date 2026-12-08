import React from 'react';
import { useTranslation } from 'react-i18next';
import { Circle, Footprints } from 'lucide-react';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { HelpResourceItem } from '@/types/helpCenter';

interface SubsHelpMenuProps {
  id: string;
  tours: readonly HelpResourceItem[];
  canRecord: boolean;
  onPlay: (item: HelpResourceItem) => void;
  onRecord: () => void;
}

const TourIcon: React.FC<{ size?: number; className?: string }> = ({
  size,
  className,
}) => (
  <Footprints
    size={size}
    className={`${className ?? ''} text-brand-blue-primary`}
    aria-hidden="true"
  />
);
const RecordIcon: React.FC<{ size?: number; className?: string }> = ({
  size,
  className,
}) => (
  <Circle
    size={size}
    className={`${className ?? ''} fill-brand-red-primary text-brand-red-primary`}
    aria-hidden="true"
  />
);

/** The Help menu on /subs: this portal's live tours, and Record a tour for admins. */
export const SubsHelpMenu: React.FC<SubsHelpMenuProps> = ({
  id,
  tours,
  canRecord,
  onPlay,
  onRecord,
}) => {
  const { t } = useTranslation();
  return (
    <MenuPanel
      id={id}
      look="help"
      aria-label={t('subsTours.menuLabel', { defaultValue: 'Help' })}
      className="fixed inset-x-4 top-20 z-50 max-h-[60vh] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72"
    >
      {tours.map((item, i) => (
        <MenuRow
          key={item.id}
          roomy
          icon={TourIcon}
          label={item.title}
          onClick={() => onPlay(item)}
          {...tourFieldAttr('subs.help-tour', 'subs-help', `row-${i + 1}`)}
        />
      ))}
      {canRecord && (
        <MenuRow
          roomy
          icon={RecordIcon}
          label={t('subsTours.record', { defaultValue: 'Record a tour' })}
          onClick={onRecord}
          className={tours.length > 0 ? 'mt-1 border-t border-slate-100' : ''}
          {...tourAttr('subs.help-record')}
        />
      )}
    </MenuPanel>
  );
};

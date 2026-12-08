import React from 'react';
import { Circle, Footprints } from 'lucide-react';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { HelpResourceItem } from '@/types/helpCenter';

interface StudentHelpMenuProps {
  id: string;
  tours: readonly HelpResourceItem[];
  onPlay: (item: HelpResourceItem) => void;
  /** Admins in View as student: record a tour of this page. */
  onRecord?: () => void;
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

/** The student Help menu: this student's live tours, by title. */
export const StudentHelpMenu: React.FC<StudentHelpMenuProps> = ({
  id,
  tours,
  onPlay,
  onRecord,
}) => (
  <MenuPanel
    id={id}
    look="help"
    aria-label="Help"
    className="absolute right-0 bottom-full mb-2 w-[min(18rem,calc(100vw-2rem))] max-h-[60vh]"
  >
    {tours.map((item, i) => (
      <MenuRow
        key={item.id}
        roomy
        icon={TourIcon}
        label={item.title}
        onClick={() => onPlay(item)}
        {...tourFieldAttr('student.help-tour', 'student-help', `row-${i + 1}`)}
      />
    ))}
    {onRecord && (
      <MenuRow
        roomy
        icon={RecordIcon}
        label="Record a tour"
        onClick={onRecord}
        className={tours.length > 0 ? 'mt-1 border-t border-slate-100' : ''}
        {...tourAttr('student.help-record')}
      />
    )}
  </MenuPanel>
);

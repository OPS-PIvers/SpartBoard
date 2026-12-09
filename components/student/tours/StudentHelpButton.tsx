import { Button } from '@/components/common/Button';
import React, { useEffect, useId, useRef, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { useRunnableTourIds } from '@/components/tours/useTourOffers';
import { requestStartTour } from '@/components/tours/tourState';
import type { HelpResourceItem } from '@/types/helpCenter';
import { StudentHelpMenu } from './StudentHelpMenu';

let mounted = 0;

/** A floating Help button on student pages; shown only when a Published student tour can run. */
export const StudentHelpButton: React.FC<{
  items: readonly HelpResourceItem[];
  /** Admins in View as student get Record a tour. */
  onRecord?: () => void;
}> = ({ items, onRecord }) => {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const runnable = useRunnableTourIds(
    items.flatMap((item) => (item.setId ? [item.setId] : []))
  );
  const tours = items.filter(
    (item) => !!item.setId && runnable.has(item.setId)
  );

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const shown = tours.length > 0 || !!onRecord;

  useEffect(() => {
    if (!shown) return;
    mounted += 1;
    document.documentElement.dataset.studentHelp = '';
    return () => {
      mounted -= 1;
      if (mounted === 0) delete document.documentElement.dataset.studentHelp;
    };
  }, [shown]);

  if (!shown) return null;

  const play = (item: HelpResourceItem) => {
    setOpen(false);
    if (item.setId) requestStartTour({ setId: item.setId });
  };

  return (
    <div
      ref={containerRef}
      className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50"
    >
      <Button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        variant="outline"
        textCase="sentence"
        shape="pill"
        className="backdrop-blur-xl touch-target-expand"
        {...tourAttr('student.help')}
      >
        <CircleHelp className="w-4 h-4" aria-hidden="true" />
        Help
      </Button>
      {open && (
        <StudentHelpMenu
          id={menuId}
          tours={tours}
          onPlay={play}
          onRecord={
            onRecord &&
            (() => {
              setOpen(false);
              onRecord();
            })
          }
        />
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import type { NeedDoPutThenTile } from '@/types';
import { MaterialsTray } from './MaterialsTray';

interface NeedPanelProps {
  widgetId: string;
  widgetType: string;
  tray: {
    items: NeedDoPutThenTile[];
    active: ReadonlySet<string>;
    toggle: (id: string) => void;
  } | null;
  children: React.ReactNode;
}

/** Need tiles with the Materials picker beside them in a tall column, or under them in a wide one. */
export const NeedPanel: React.FC<NeedPanelProps> = ({
  widgetId,
  widgetType,
  tray,
  children,
}) => {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [tall, setTall] = useState(true);
  useEffect(() => {
    if (!el) return;
    const measure = () => setTall(el.clientHeight > el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);

  if (!tray || tray.items.length === 0) return <>{children}</>;
  return (
    <div
      ref={setEl}
      className={`flex h-full w-full ${tall ? 'flex-row' : 'flex-col-reverse'}`}
      style={{ gap: '0.4em' }}
    >
      <MaterialsTray
        widgetId={widgetId}
        widgetType={widgetType}
        items={tray.items}
        activeIds={tray.active}
        onToggle={tray.toggle}
        orientation={tall ? 'vertical' : 'horizontal'}
      />
      <div className="min-h-0 min-w-0 flex-1">{children}</div>
    </div>
  );
};

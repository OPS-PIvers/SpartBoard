// The format row: one line of settings; whatever doesn't fit moves, in order, into a More menu at its end.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { FormatPopover } from './FormatPopover';

const MORE_PX = 44;

type Part = HTMLElement | SVGElement;
const isDivider = (el: Element) => el.getAttribute('aria-hidden') === 'true';

/** Index of the first part that doesn't fit in `room` px, or null when all fit. */
const firstOverflow = (parts: Part[], left: number, room: number) => {
  const i = parts.findIndex(
    (el) => el.getBoundingClientRect().right - left > room + 0.5
  );
  return i < 0 ? null : i;
};

export const FormatRow: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState<number | null>(null);

  const measure = () => {
    const row = rowRef.current;
    if (!row) return;
    const parts = Array.from(row.children) as Part[];
    for (const el of parts) if (el.style.display) el.style.display = '';
    // The whole space, with or without the More button in it.
    const room = row.parentElement?.clientWidth ?? row.clientWidth;
    const left = row.getBoundingClientRect().left;
    let cut = firstOverflow(parts, left, room);
    // Room for the More button once anything moves into it.
    if (cut !== null) cut = firstOverflow(parts, left, room - MORE_PX);
    // A divider never ends the row.
    while (cut !== null && cut > 0 && isDivider(parts[cut - 1])) cut -= 1;
    parts.forEach((el, k) => {
      if (cut !== null && k >= cut) el.style.display = 'none';
    });
    setFrom((f) => (f === cut ? f : cut));
  };
  const measureRef = useRef(measure);
  // Each render can change the settings, so it measures again.
  useLayoutEffect(() => {
    measureRef.current = measure;
    measure();
  });
  useLayoutEffect(() => {
    const box = rowRef.current?.parentElement;
    if (!box) return;
    const ro = new ResizeObserver(() => measureRef.current());
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5">
      <div
        ref={rowRef}
        data-testid="playground-format-row"
        className="flex min-w-0 items-center gap-1.5 overflow-hidden *:shrink-0"
      >
        {children}
      </div>
      {from !== null && (
        <FormatPopover
          label="More"
          anchor={tourAttr('playground.format-more')}
          icon={MoreHorizontal}
          iconOnly
          width={460}
        >
          <MoreParts from={from}>{children}</MoreParts>
        </FormatPopover>
      )}
    </div>
  );
};

/** The row's settings from `from` on, wrapped in a panel. */
const MoreParts: React.FC<{ from: number; children: React.ReactNode }> = ({
  from,
  children,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const parts = Array.from(ref.current?.children ?? []) as Part[];
    parts.forEach((el, k) => {
      el.style.display = k < from || isDivider(el) ? 'none' : '';
    });
  });
  return (
    <div ref={ref} className="flex flex-wrap items-center gap-2">
      {children}
    </div>
  );
};

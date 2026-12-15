import React from 'react';
import { RotateCcw } from 'lucide-react';
import { IconButton } from '@/components/common/IconButton';
import { tourAttr } from '@/config/tourAnchors';
import type { WidgetData } from '@/types';

interface TallyPanelProps {
  widget: WidgetData;
  outcomes: string[];
  counts: Record<string, number>;
  labelFor: (outcome: string) => string;
  colorFor?: (outcome: string) => string | undefined;
  title: string;
  clearLabel: string;
  onClear: () => void;
}

/** Bar per outcome, so a class can watch the results even out. */
export const TallyPanel: React.FC<TallyPanelProps> = ({
  widget,
  outcomes,
  counts,
  labelFor,
  colorFor,
  title,
  clearLabel,
  onClear,
}) => {
  const max = Math.max(1, ...outcomes.map((o) => counts[o] ?? 0));
  const total = outcomes.reduce((n, o) => n + (counts[o] ?? 0), 0);
  const showEvery = outcomes.length > 16 ? Math.ceil(outcomes.length / 12) : 1;
  return (
    <div
      data-testid="dice-tally"
      className="flex flex-col w-full min-h-0 rounded-xl bg-white/85 border border-slate-200"
      style={{
        height: 'clamp(64px, 30cqmin, 180px)',
        padding: 'clamp(4px, 1.5cqmin, 10px) clamp(6px, 2cqmin, 14px)',
      }}
    >
      <div className="flex items-center justify-between shrink-0">
        <span
          className="font-semibold text-slate-600 truncate"
          style={{
            fontSize:
              'calc(clamp(10px, 3cqmin, 20px) * var(--widget-text-scale, 1))',
          }}
        >
          {title}
        </span>
        <IconButton
          {...tourAttr('dice.tally-clear', widget.id, widget.type)}
          icon={<RotateCcw className="w-3.5 h-3.5" />}
          label={clearLabel}
          title={clearLabel}
          variant="muted"
          size="xs"
          disabled={total === 0}
          onClick={onClear}
        />
      </div>
      <div
        className="flex-1 min-h-0 flex items-end"
        style={{ gap: outcomes.length > 16 ? 1 : 'clamp(2px, 1cqmin, 6px)' }}
      >
        {outcomes.map((o, i) => {
          const n = counts[o] ?? 0;
          return (
            <div
              key={o}
              className="flex-1 min-w-0 h-full flex flex-col items-center justify-end"
              title={`${labelFor(o)}: ${n}`}
            >
              {outcomes.length <= 16 && (
                <span
                  className="tabular-nums text-slate-500 leading-none"
                  style={{
                    fontSize:
                      'calc(clamp(8px, 2.4cqmin, 18px) * var(--widget-text-scale, 1))',
                  }}
                >
                  {n}
                </span>
              )}
              <div
                className="w-full rounded-t-sm bg-brand-blue-primary/80 motion-safe:transition-[height] motion-safe:duration-300"
                style={{
                  height: `${(n / max) * 70}%`,
                  minHeight: n ? 2 : 0,
                  backgroundColor: colorFor?.(o),
                }}
              />
              <span
                className="tabular-nums text-slate-600 leading-none whitespace-nowrap"
                style={{
                  fontSize:
                    'calc(clamp(8px, 2.4cqmin, 18px) * var(--widget-text-scale, 1))',
                  paddingTop: 2,
                  visibility: i % showEvery === 0 ? 'visible' : 'hidden',
                }}
              >
                {labelFor(o)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

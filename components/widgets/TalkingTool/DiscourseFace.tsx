import React from 'react';
import { Hand } from 'lucide-react';
import {
  BuildingTalkingToolContent,
  TalkingToolConfig,
  TalkingToolView,
  WidgetData,
} from '@/types';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { tourFieldAttr } from '@/config/tourAnchors';

interface DiscourseFaceProps {
  widget: WidgetData;
  content: BuildingTalkingToolContent;
  surfaceBg: string;
}

const VIEW_OPTIONS: { value: TalkingToolView; label: string }[] = [
  { value: 'both', label: 'Both' },
  { value: 'starters', label: 'Starters' },
  { value: 'signals', label: 'Signals' },
];

// A run of underscores becomes one clean blank to write on.
const withBlanks = (text: string): React.ReactNode[] =>
  text
    .split(/(_{2,})/)
    .map((part, i) =>
      /^_{2,}$/.test(part) ? (
        <span
          key={i}
          aria-hidden="true"
          className="inline-block border-b-[0.1em] border-slate-600"
          style={{ width: '3.5em', transform: 'translateY(0.1em)' }}
        />
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );

export const DiscourseFace: React.FC<DiscourseFaceProps> = ({
  widget,
  content,
  surfaceBg,
}) => {
  const { updateWidget } = useDashboardActions();
  const { starters, signals } = content;
  const config = widget.config as TalkingToolConfig;

  const canToggle = starters.length > 0 && signals.length > 0;
  const view: TalkingToolView = !canToggle
    ? 'both'
    : (config.discourseView ?? 'both');
  const showSignals = signals.length > 0 && view !== 'starters';
  const showStarters = starters.length > 0 && view !== 'signals';
  const reserveIcon = starters.some((s) => s.imageUrl);

  return (
    <div
      className="flex h-full w-full select-none flex-col overflow-y-auto custom-scrollbar rounded-(--window-radius,0px)"
      style={{
        backgroundColor: surfaceBg,
        padding: '4cqmin',
        gap: '4cqmin',
        fontSize: 'calc(4cqmin * var(--widget-text-scale, 1))',
      }}
    >
      {canToggle && (
        <SegmentedControl
          value={view}
          onChange={(next) =>
            updateWidget(widget.id, {
              config: { ...config, discourseView: next },
            })
          }
          options={VIEW_OPTIONS.map((o) => ({
            ...o,
            anchor: tourFieldAttr('talking-tool.view', widget.type, o.value),
          }))}
          ariaLabel="Show"
          role="radiogroup"
          size="touch"
          className="shrink-0 self-center"
        />
      )}

      {showSignals && (
        <div
          className="grid shrink-0"
          style={{
            gridTemplateColumns: `repeat(${Math.min(signals.length, 4)}, minmax(0, 1fr))`,
            gap: '3cqmin',
          }}
        >
          {signals.map((signal) => (
            <figure
              key={signal.id}
              className="m-0 flex flex-col items-center rounded-2xl border border-slate-200 bg-white shadow-xs"
              style={{ padding: '2.5cqmin', gap: '1.5cqmin' }}
            >
              <div
                className="flex w-full items-center justify-center"
                style={{ height: '22cqmin' }}
              >
                {signal.imageUrl ? (
                  <img
                    src={signal.imageUrl}
                    alt=""
                    className="max-h-full max-w-full object-contain"
                    draggable={false}
                  />
                ) : (
                  <Hand
                    aria-hidden="true"
                    className="text-slate-400"
                    style={{ width: '14cqmin', height: '14cqmin' }}
                  />
                )}
              </div>
              <figcaption className="text-center font-black leading-tight text-slate-700">
                {signal.label}
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {showStarters && (
        <ul className="flex flex-col" style={{ gap: '2cqmin' }}>
          {starters.map((starter) => (
            <li
              key={starter.id}
              className="flex items-center rounded-r-lg border-l-4 border-brand-blue-primary bg-slate-50 font-medium leading-relaxed text-slate-700 shadow-xs"
              style={{ padding: '1.5cqmin 3cqmin', gap: '3cqmin' }}
            >
              {reserveIcon && (
                <span
                  className="flex shrink-0 items-center justify-center"
                  style={{ width: '9cqmin', height: '9cqmin' }}
                >
                  {starter.imageUrl && (
                    <img
                      src={starter.imageUrl}
                      alt=""
                      className="max-h-full max-w-full object-contain"
                      draggable={false}
                    />
                  )}
                </span>
              )}
              <span>{withBlanks(starter.text)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

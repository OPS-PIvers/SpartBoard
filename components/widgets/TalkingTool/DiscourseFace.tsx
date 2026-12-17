import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Hand } from 'lucide-react';
import {
  BuildingTalkingToolContent,
  TalkingToolConfig,
  TalkingToolView,
  WidgetData,
} from '@/types';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import { Button } from '@/components/common/Button';
import { tourFieldAttr } from '@/config/tourAnchors';

interface DiscourseFaceProps {
  widget: WidgetData;
  content: BuildingTalkingToolContent;
  surfaceBg: string;
}

type SectionId = 'starters' | 'signals';

const TITLES: Record<SectionId, string> = {
  starters: 'Sentence starters',
  signals: 'Silent signals',
};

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

const useSize = () => {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, size] as const;
};

/** The largest text size, in px, at which the list fits its box with no scrolling. */
const fitFontPx = (box: HTMLElement, list: HTMLElement) => {
  const original = list.style.fontSize;
  const fits = (n: number) => {
    list.style.fontSize = `${n}px`;
    return (
      list.offsetHeight <= box.clientHeight &&
      list.scrollWidth <= box.clientWidth
    );
  };
  let lo = 8;
  let hi = Math.max(lo, Math.min(box.clientHeight * 0.3, 96));
  if (!fits(hi)) {
    while (hi - lo > 0.5) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
  } else lo = hi;
  list.style.fontSize = original;
  return lo;
};

const useFitFont = (
  box: HTMLElement | null,
  list: HTMLElement | null,
  key: string
) => {
  const [px, setPx] = useState(16);
  useEffect(() => {
    if (!box || !list) return;
    const observer = new ResizeObserver(() => setPx(fitFontPx(box, list)));
    observer.observe(box);
    return () => observer.disconnect();
  }, [box, list, key]);
  return px;
};

const ViewToggle: React.FC<{
  widget: WidgetData;
  showStarters: boolean;
  showSignals: boolean;
  onChange: (next: TalkingToolView) => void;
}> = ({ widget, showStarters, showSignals, onChange }) => {
  const chip = (id: SectionId, on: boolean) => (
    <Button
      key={id}
      type="button"
      {...tourFieldAttr('talking-tool.view', widget.type, `toggle-${id}`)}
      aria-pressed={on}
      onClick={() => {
        // At least one section always stays on.
        if (on && showStarters !== showSignals) return;
        const starters = id === 'starters' ? !on : showStarters;
        const signals = id === 'signals' ? !on : showSignals;
        onChange(
          starters && signals ? 'both' : starters ? 'starters' : 'signals'
        );
      }}
      variant={on ? 'primary' : 'outline'}
      textCase="sentence"
      shape="pill"
      className="!px-2 !py-0.5 !text-[11px] leading-tight [-webkit-tap-highlight-color:transparent]"
    >
      {id === 'starters' ? 'Starters' : 'Signals'}
    </Button>
  );
  return (
    <div className="flex shrink-0 items-center gap-1">
      {chip('starters', showStarters)}
      {chip('signals', showSignals)}
    </div>
  );
};

const Section: React.FC<{
  id: SectionId;
  toolbar?: React.ReactNode;
  style?: React.CSSProperties;
  children: React.ReactNode;
}> = ({ id, toolbar, style, children }) => (
  <section className="flex min-h-0 min-w-0 flex-col" style={style}>
    <div
      className="flex shrink-0 items-center justify-between"
      style={{ gap: '1cqmin', marginBottom: '1.5cqmin' }}
    >
      <h3
        // allow-uppercase-label: sized from the window, which SectionLabel cannot do
        className="m-0 font-black uppercase tracking-wide text-slate-500"
        style={{
          fontSize:
            'calc(max(11px, 2.6cqmin) * min(var(--widget-text-scale, 1), 1))',
        }}
      >
        {TITLES[id]}
      </h3>
      {toolbar}
    </div>
    {children}
  </section>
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
  const both = showSignals && showStarters;
  const setView = (next: TalkingToolView) =>
    updateWidget(widget.id, { config: { ...config, discourseView: next } });
  const toggle = canToggle ? (
    <ViewToggle
      widget={widget}
      showStarters={showStarters}
      showSignals={showSignals}
      onChange={setView}
    />
  ) : undefined;
  const reserveIcon = starters.some((s) => s.imageUrl);

  const [setRoot, size] = useSize();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const fitKey = `${starters.map((s) => s.text).join('|')}#${reserveIcon}#${showSignals}`;
  const fontPx = useFitFont(box, list, fitKey);

  // Side by side when wide, stacked when tall.
  const wide = size.w >= size.h * 0.9;
  const signalsDir: 'row' | 'column' = both
    ? wide
      ? 'column'
      : 'row'
    : wide
      ? 'row'
      : 'column';

  return (
    <div
      className="flex h-full w-full select-none overflow-hidden rounded-(--window-radius,0px)"
      style={{ backgroundColor: surfaceBg }}
    >
      <div
        ref={setRoot}
        className="flex min-h-0 min-w-0 flex-1"
        style={{
          flexDirection: wide ? 'row' : 'column',
          // Clear of the window's 16px inner drag strips.
          padding: 'max(2.5cqmin, 17px)',
          gap: '3cqmin',
        }}
      >
        {showSignals && (
          <Section
            id="signals"
            toolbar={showStarters ? undefined : toggle}
            style={{
              flex: showStarters ? (wide ? '0 0 38%' : '0 0 40%') : '1 1 0',
            }}
          >
            <div
              className="flex min-h-0 flex-1"
              style={{ flexDirection: signalsDir, gap: '2cqmin' }}
            >
              {signals.map((signal) => (
                <figure
                  key={signal.id}
                  className="m-0 flex min-h-0 min-w-0 flex-1 flex-col items-center rounded-2xl border border-slate-200 bg-white shadow-xs"
                  style={{ padding: '1.5cqmin', gap: '1cqmin' }}
                >
                  <div className="flex min-h-0 w-full flex-1 items-center justify-center">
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
                        style={{ width: '40%', height: '40%' }}
                      />
                    )}
                  </div>
                  <figcaption
                    className="shrink-0 text-center font-black leading-tight text-slate-700"
                    style={{
                      fontSize:
                        'calc(max(12px, 3.6cqmin) * min(var(--widget-text-scale, 1), 1))',
                    }}
                  >
                    {signal.label}
                  </figcaption>
                </figure>
              ))}
            </div>
          </Section>
        )}

        {showStarters && (
          <Section id="starters" toolbar={toggle} style={{ flex: '1 1 0' }}>
            <div ref={setBox} className="min-h-0 flex-1 overflow-hidden">
              <ul
                ref={setList}
                className="m-0 flex w-full list-none flex-col p-0"
                style={{
                  fontSize: `calc(${fontPx}px * min(var(--widget-text-scale, 1), 1))`,
                  gap: '0.4em',
                }}
              >
                {starters.map((starter) => (
                  <li
                    key={starter.id}
                    className="flex items-center rounded-r-lg border-l-4 border-brand-blue-primary bg-slate-50 font-medium leading-snug text-slate-700 shadow-xs"
                    style={{ padding: '0.3em 0.6em', gap: '0.6em' }}
                  >
                    {reserveIcon && (
                      <span
                        className="flex shrink-0 items-center justify-center"
                        style={{ width: '1.8em', height: '1.8em' }}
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
                    <span className="min-w-0">{withBlanks(starter.text)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Section>
        )}
      </div>
    </div>
  );
};

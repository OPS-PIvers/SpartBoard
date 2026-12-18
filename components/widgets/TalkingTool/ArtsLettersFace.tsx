import React, { useState } from 'react';
import { TalkingToolCategory, WidgetData } from '@/types';
import { Button } from '@/components/common/Button';
import { tourFieldAttr } from '@/config/tourAnchors';
import { getIcon } from './constants';
import { useFitFont, withBlanks } from './fitText';

interface ArtsLettersFaceProps {
  widget: WidgetData;
  categories: TalkingToolCategory[];
  activeId: string;
  onSelect: (id: string) => void;
  surfaceBg: string;
}

export const ArtsLettersFace: React.FC<ArtsLettersFaceProps> = ({
  widget,
  categories,
  activeId,
  onSelect,
  surfaceBg,
}) => {
  const active = categories.find((c) => c.id === activeId) ?? categories[0];
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const reserveIcon = active.stems.some((s) => s.imageUrl);
  const fitKey = `${active.id}#${active.stems.map((s) => s.text).join('|')}#${reserveIcon}#${categories.length}`;
  const fontPx = useFitFont(box, list, fitKey);

  return (
    <div
      className="flex h-full w-full select-none overflow-hidden rounded-(--window-radius,0px)"
      style={{ backgroundColor: surfaceBg }}
    >
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        style={{
          // Clear of the window's 16px inner drag strips.
          padding: 'max(2.5cqmin, 17px)',
          gap: '2.5cqmin',
        }}
      >
        <div
          role="group"
          aria-label="Stem categories"
          className="flex shrink-0 flex-wrap"
          style={{ gap: '1.2cqmin' }}
        >
          {categories.map((cat) => {
            const isActive = cat.id === active.id;
            const Icon = getIcon(cat.icon);
            return (
              <Button
                key={cat.id}
                type="button"
                aria-pressed={isActive}
                {...tourFieldAttr('talking-tool.category', widget.type, cat.id)}
                onClick={() => onSelect(cat.id)}
                variant="outline"
                textCase="sentence"
                shape="pill"
                className="!px-2.5 !py-1 [-webkit-tap-highlight-color:transparent]"
                style={{
                  fontSize:
                    'calc(max(12px, 3.2cqmin) * min(var(--widget-text-scale, 1), 1))',
                  ...(isActive
                    ? {
                        backgroundColor: cat.color,
                        borderColor: cat.color,
                        color: '#ffffff',
                      }
                    : { borderColor: cat.color, color: cat.color }),
                }}
              >
                <Icon aria-hidden="true" className="h-[1.2em] w-[1.2em]" />
                {cat.label}
              </Button>
            );
          })}
        </div>

        <div ref={setBox} className="min-h-0 flex-1 overflow-hidden">
          <ul
            ref={setList}
            className="m-0 flex w-full list-none flex-col p-0"
            style={{
              fontSize: `calc(${fontPx}px * min(var(--widget-text-scale, 1), 1))`,
              gap: '0.4em',
            }}
          >
            {active.stems.map((stem) => (
              <li
                key={stem.id}
                className="flex items-center rounded-r-lg border-l-4 bg-slate-50 font-medium leading-snug text-slate-700 shadow-xs"
                style={{
                  borderLeftColor: active.color,
                  padding: '0.3em 0.6em',
                  gap: '0.6em',
                }}
              >
                {reserveIcon && (
                  <span
                    className="flex shrink-0 items-center justify-center"
                    style={{ width: '1.8em', height: '1.8em' }}
                  >
                    {stem.imageUrl && (
                      <img
                        src={stem.imageUrl}
                        alt=""
                        className="max-h-full max-w-full object-contain"
                        draggable={false}
                      />
                    )}
                  </span>
                )}
                <span className="min-w-0">{withBlanks(stem.text)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};

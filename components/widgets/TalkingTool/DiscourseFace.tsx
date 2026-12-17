import React from 'react';
import { Hand } from 'lucide-react';
import { BuildingTalkingToolContent } from '@/types';

interface DiscourseFaceProps {
  content: BuildingTalkingToolContent;
  surfaceBg: string;
}

export const DiscourseFace: React.FC<DiscourseFaceProps> = ({
  content,
  surfaceBg,
}) => {
  const { starters, signals } = content;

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
      {signals.length > 0 && (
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

      {starters.length > 0 && (
        <ul className="flex flex-col" style={{ gap: '2cqmin' }}>
          {starters.map((starter) => (
            <li
              key={starter.id}
              className="flex items-center justify-between rounded-r-lg border-l-4 border-brand-blue-primary bg-slate-50 font-medium leading-relaxed text-slate-700 shadow-xs"
              style={{ padding: '1.5cqmin 3cqmin', gap: '3cqmin' }}
            >
              <span>{starter.text}</span>
              {starter.imageUrl && (
                <img
                  src={starter.imageUrl}
                  alt=""
                  className="shrink-0 object-contain"
                  style={{ width: '9cqmin', height: '9cqmin' }}
                  draggable={false}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

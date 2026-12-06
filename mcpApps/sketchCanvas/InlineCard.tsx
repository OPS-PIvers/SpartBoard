// The sketch canvas when it sits in the chat's flow: the sketch's Frames and a way into the full screen editor.
import React from 'react';
import { Star } from 'lucide-react';
import type { Sketch } from '@/types/sketch';
import { frameSummary } from './frameSummary';
import { MessageBox } from './MessageBox';

interface Props {
  sketch: Sketch;
  openUrl: string;
  onEdit: () => void;
  open: (url: string) => void;
  sendText: (text: string) => Promise<boolean>;
}

const secondaryBtn =
  'rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light';

export const InlineCard: React.FC<Props> = ({
  sketch,
  openUrl,
  onEdit,
  open,
  sendText,
}) => (
  <section className="overflow-hidden bg-white font-sans text-slate-800">
    <header className="flex items-center gap-2 bg-brand-blue-dark px-4 py-3 text-white">
      <h1 className="min-w-0 flex-1 truncate text-base font-semibold">
        {sketch.title}
      </h1>
      <span className="shrink-0 text-xs text-white/75">
        {sketch.status === 'built' ? 'Built' : 'Open'}
      </span>
    </header>
    <ul className="max-h-72 overflow-y-auto pb-1">
      {sketch.frames.map((f) => (
        <li
          key={f.id}
          className="flex items-center gap-3 border-b border-slate-200 px-4 py-2.5 text-sm last:border-b-0"
        >
          <span className="min-w-0 flex-1 truncate font-semibold">
            {f.name}
          </span>
          <span className="shrink-0 text-slate-600">{frameSummary(f)}</span>
          {sketch.chosenFrameId === f.id && (
            <Star
              className="h-4 w-4 shrink-0 fill-amber-400 text-amber-500"
              aria-label="Chosen frame"
            />
          )}
        </li>
      ))}
    </ul>
    <div className="flex flex-wrap items-center justify-center gap-2 border-t border-slate-200 px-4 py-3">
      {/* no-tour-anchor: the canvas runs in a Claude chat, where live tours can't go */}
      <button
        type="button"
        onClick={onEdit}
        className="rounded-lg bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light"
      >
        Edit sketch
      </button>
      {openUrl && (
        // no-tour-anchor: the canvas runs in a Claude chat, where live tours can't go
        <button
          type="button"
          onClick={() => open(openUrl)}
          className={secondaryBtn}
        >
          Open in SpartBoard
        </button>
      )}
    </div>
    <div className="border-t border-slate-200 px-4 py-3">
      <MessageBox send={sendText} tone="light" />
    </div>
  </section>
);

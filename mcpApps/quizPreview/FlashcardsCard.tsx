// The flashcard card Claude shows after a flashcard tool: a flip viewer, the card list and a box to ask for changes.
import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Layers } from 'lucide-react';
import { MAX_ASK, flashcardMessage, wholeSetMessage } from './messages';
import type { CardActions } from './cardActions';
import type { FlashcardsView } from './types';

export const FlashcardsCard: React.FC<{
  view: FlashcardsView;
  actions: CardActions;
  openUrl: string;
  superseded: boolean;
}> = ({ view, actions, openUrl, superseded }) => {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [target, setTarget] = useState('all');
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');

  const total = view.cards.length;
  const current = total > 0 ? Math.min(index, total - 1) : -1;
  const card = current >= 0 ? view.cards[current] : undefined;
  const canFlip = Boolean(card?.definition);
  const showBack = canFlip && flipped;

  const go = (step: number) => {
    setIndex(Math.max(0, Math.min(total - 1, current + step)));
    setFlipped(false);
  };

  const send = () => {
    const ask = text.trim();
    if (!ask) return;
    const chosen = view.cards[Number(target)];
    setStatus('Sending…');
    void actions
      .ask(
        chosen
          ? flashcardMessage(view, chosen, ask)
          : wholeSetMessage(view, ask)
      )
      .then((ok) => {
        setStatus(ok ? 'Sent to Claude.' : 'Not sent.');
        if (ok) setText('');
      });
  };

  const picture = showBack ? card?.definition_image_url : card?.term_image_url;

  return (
    <div className="bg-white font-sans">
      <div className="flex items-center gap-2 bg-slate-900 px-3 py-2 text-white">
        <Layers className="h-4 w-4 shrink-0 text-slate-300" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-bold">
          {view.title}
        </span>
        <span className="shrink-0 text-xs text-slate-300">
          {total} {total === 1 ? 'card' : 'cards'}
        </span>
        {/* no-tour-anchor: inside Claude */}
        <button
          type="button"
          className="rounded-lg p-1.5 text-slate-200 transition-colors hover:bg-white/10"
          onClick={() => actions.open(openUrl)}
          title="Open SpartBoard"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">Open SpartBoard</span>
        </button>
      </div>
      {superseded && (
        <p className="border-b border-slate-200 bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700">
          A newer version is below.
        </p>
      )}
      <div className="space-y-3 p-4">
        {view.description && (
          <p className="text-sm text-slate-600">{view.description}</p>
        )}
        {card && (
          <div className="space-y-2">
            {/* no-tour-anchor: inside Claude */}
            <button
              type="button"
              onClick={() => canFlip && setFlipped((f) => !f)}
              aria-label={
                canFlip
                  ? showBack
                    ? `Definition: ${card.definition}. Show the term`
                    : `Term: ${card.term}. Show the definition`
                  : `Term: ${card.term}`
              }
              className={`flex min-h-40 w-full flex-col items-center justify-center gap-3 rounded-xl border px-6 py-8 text-center transition-colors ${
                showBack
                  ? 'border-brand-blue-primary/30 bg-brand-blue-primary/5'
                  : 'border-slate-200 bg-slate-50'
              } ${canFlip ? 'hover:border-brand-blue-primary' : 'cursor-default'}`}
            >
              <span className="text-xs font-bold uppercase tracking-wide text-slate-400">
                {showBack ? 'Definition' : 'Term'}
              </span>
              {picture && (
                <img
                  src={picture}
                  alt=""
                  className="max-h-40 max-w-full rounded-lg object-contain"
                />
              )}
              <span className="whitespace-pre-wrap text-lg font-semibold text-slate-800">
                {showBack ? card.definition : card.term}
              </span>
            </button>
            <div className="flex items-center justify-between">
              {/* no-tour-anchor: inside Claude */}
              <button
                type="button"
                onClick={() => go(-1)}
                disabled={current <= 0}
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
                Previous
              </button>
              <span className="text-xs text-slate-500">
                {current + 1} of {total}
              </span>
              {/* no-tour-anchor: inside Claude */}
              <button
                type="button"
                onClick={() => go(1)}
                disabled={current >= total - 1}
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>
        )}
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {view.cards.map((c) => (
            <li key={c.id} className="flex gap-3 px-3 py-2 text-sm">
              <span className="w-6 shrink-0 text-right text-xs font-bold text-slate-400">
                {c.n}
              </span>
              <span className="min-w-0 flex-1 font-semibold text-slate-800">
                {c.term}
              </span>
              <span className="min-w-0 flex-1 text-slate-600">
                {c.definition}
              </span>
              {c.changed && (
                <span className="shrink-0 self-start rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                  Updated
                </span>
              )}
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          {/* no-tour-anchor: inside Claude */}
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            aria-label="What to change"
            disabled={superseded}
            className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-bold text-slate-700"
          >
            <option value="all">All cards</option>
            {view.cards.map((c, i) => (
              <option key={c.id} value={String(i)}>
                {c.n}. {c.term}
              </option>
            ))}
          </select>
          {/* no-tour-anchor: inside Claude */}
          <textarea
            value={text}
            maxLength={MAX_ASK}
            rows={2}
            disabled={superseded}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="For example: make the definitions shorter"
            aria-label="What should change"
            className="min-w-0 flex-1 resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-brand-blue-primary focus:outline-none focus:ring-2 focus:ring-brand-blue-primary/20"
          />
          {/* no-tour-anchor: inside Claude */}
          <button
            type="button"
            onClick={send}
            disabled={superseded || !text.trim()}
            className="rounded-lg bg-brand-blue-dark px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-brand-blue-primary disabled:opacity-40"
          >
            Send
          </button>
        </div>
        {status && (
          <p role="status" className="text-xs text-slate-500">
            {status}
          </p>
        )}
      </div>
    </div>
  );
};

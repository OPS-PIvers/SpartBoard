// The Message Claude box of the sketch canvas, in the top bar and on the card in the chat.
import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { MAX_CANVAS_ASK } from './canvasMessages';

interface Props {
  /** Saves, then puts the admin's words in the chat; resolves true when the host took them. */
  send: (text: string) => Promise<boolean>;
  tone: 'dark' | 'light';
}

const TONE = {
  dark: {
    box: 'bg-white/10 focus-within:ring-white/70',
    input: 'w-40 xl:w-64 text-white placeholder:text-white/60',
    button:
      'text-white/80 hover:bg-white/15 hover:text-white focus-visible:ring-white/70',
    error: 'text-red-200',
  },
  light: {
    box: 'flex-1 border border-slate-300 bg-white focus-within:ring-brand-blue-light',
    input: 'flex-1 text-slate-800 placeholder:text-slate-500',
    button:
      'text-brand-blue-primary hover:bg-brand-blue-lighter focus-visible:ring-brand-blue-light',
    error: 'text-red-700',
  },
};

export const MessageBox: React.FC<Props> = ({ send, tone }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const t = TONE[tone];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const ok = await send(text);
    setBusy(false);
    if (ok) setText('');
    else setFailed(true);
  };

  return (
    <div className="flex min-w-0 items-center gap-2">
      <form
        onSubmit={(e) => void submit(e)}
        className={`flex min-w-0 items-center gap-1 rounded-md pl-2 focus-within:ring-2 ${t.box}`}
      >
        {/* no-tour-anchor: the canvas runs in a Claude chat, where live tours can't go */}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_CANVAS_ASK}
          aria-label="Message Claude"
          placeholder="Message Claude"
          className={`min-w-0 bg-transparent py-1.5 text-sm focus:outline-hidden ${t.input}`}
        />
        {/* no-tour-anchor: the canvas runs in a Claude chat, where live tours can't go */}
        <button
          type="submit"
          disabled={busy}
          aria-label="Send to Claude"
          title="Send to Claude"
          className={`relative touch-target-expand inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md disabled:opacity-40 focus-visible:outline-hidden focus-visible:ring-2 ${t.button}`}
        >
          <Send className="h-4 w-4" aria-hidden />
        </button>
      </form>
      {failed && (
        <span
          role="status"
          className={`shrink-0 text-xs font-semibold ${t.error}`}
        >
          Couldn&apos;t send. Try again.
        </span>
      )}
    </div>
  );
};

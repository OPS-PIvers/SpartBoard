import React from 'react';

export type BubbleVerdict = 'right' | 'wrong' | 'key';

const VERDICT_RING: Record<BubbleVerdict, string> = {
  right: 'ring-2 ring-emerald-600 ring-offset-1',
  wrong: 'ring-2 ring-brand-red-primary ring-offset-1',
  key: 'ring-2 ring-emerald-600 ring-offset-1',
};

export const BubbleLetterButton: React.FC<
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className'> & {
    letter: string;
    on: boolean;
    verdict?: BubbleVerdict;
  }
> = ({ letter, on, verdict, type = 'button', ...rest }) => (
  <button
    {...rest}
    type={type}
    aria-pressed={on}
    className={`h-7 w-7 shrink-0 rounded-full border text-xs font-bold disabled:cursor-wait ${
      on
        ? 'border-slate-900 bg-slate-900 text-white'
        : 'border-slate-300 text-slate-700 hover:bg-brand-blue-lighter/40'
    } ${verdict ? VERDICT_RING[verdict] : ''}`}
  >
    {letter}
  </button>
);

import React, { useMemo, useState } from 'react';
import { ClipboardPaste, X } from 'lucide-react';
import type { FlashcardCard } from '@/types';
import {
  parseFlashcardText,
  type FlashcardImportSeparator,
} from './utils/flashcardImport';
import { tourTypeAttr } from '@/config/tourAnchors';

interface PasteImportDrawerProps {
  onClose: () => void;
  onImport: (cards: FlashcardCard[]) => void;
  termOnly?: boolean;
}

export const PasteImportDrawer: React.FC<PasteImportDrawerProps> = ({
  onClose,
  onImport,
  termOnly = false,
}) => {
  const [source, setSource] = useState('');
  const [separator, setSeparator] = useState<FlashcardImportSeparator>('auto');
  const [customSeparator, setCustomSeparator] = useState('');

  const preview = useMemo(() => {
    try {
      return {
        result: parseFlashcardText(source, {
          separator,
          customSeparator,
          termOnly,
        }),
        error: null,
      };
    } catch (error) {
      return {
        result: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }, [customSeparator, separator, source, termOnly]);

  const cards = preview.result?.cards ?? [];

  return (
    <aside
      className="flex h-full shrink-0 flex-col border-l border-slate-200 bg-white shadow-xl"
      style={{ width: '42cqw', maxWidth: '420px' }}
    >
      <header
        className="flex items-center justify-between border-b border-slate-200"
        style={{ padding: 'min(14px, 3cqmin)' }}
      >
        <div className="flex items-center" style={{ gap: 'min(8px, 2cqmin)' }}>
          <ClipboardPaste
            className="text-rose-600"
            style={{ width: 'min(20px, 5cqmin)', height: 'min(20px, 5cqmin)' }}
          />
          <div>
            <h3
              className="font-black text-slate-800"
              style={{
                fontSize:
                  'calc(min(16px, 5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              Paste cards
            </h3>
            <p
              className="text-slate-500"
              style={{
                fontSize:
                  'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              Paste two columns from Quizlet, Sheets, or a document.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg text-slate-500 hover:bg-slate-100"
          style={{ padding: 'min(6px, 1.5cqmin)' }}
          aria-label="Close paste import"
          {...tourTypeAttr('flashcards.paste-close', 'flashcards')}
        >
          <X
            style={{
              width: 'min(18px, 4.5cqmin)',
              height: 'min(18px, 4.5cqmin)',
            }}
          />
        </button>
      </header>

      <div
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
        style={{ gap: 'min(12px, 3cqmin)', padding: 'min(14px, 3cqmin)' }}
      >
        <label className="font-bold text-slate-700">
          <span
            style={{
              fontSize:
                'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Separator
          </span>
          <select
            value={separator}
            {...tourTypeAttr('flashcards.paste-separator', 'flashcards')}
            onChange={(event) =>
              setSeparator(event.target.value as FlashcardImportSeparator)
            }
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white outline-hidden focus:ring-2 focus:ring-rose-500/30"
            style={{
              padding: 'min(8px, 2cqmin)',
              fontSize: 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <option value="auto">Auto-detect</option>
            <option value="tab">Tab</option>
            <option value="comma">Comma</option>
            <option value="dash">Space - dash - space</option>
            <option value="custom">Custom</option>
          </select>
        </label>

        {separator === 'custom' && (
          <label className="font-bold text-slate-700">
            <span
              style={{
                fontSize:
                  'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              Custom separator
            </span>
            <input
              value={customSeparator}
              {...tourTypeAttr(
                'flashcards.paste-custom-separator',
                'flashcards'
              )}
              onChange={(event) => setCustomSeparator(event.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 outline-hidden focus:ring-2 focus:ring-rose-500/30"
              style={{
                padding: 'min(8px, 2cqmin)',
                fontSize:
                  'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
              placeholder="e.g. ::"
            />
          </label>
        )}

        <label
          className="flex flex-1 flex-col font-bold text-slate-700"
          style={{ minHeight: 'min(140px, 35cqh)' }}
        >
          <span
            style={{
              fontSize:
                'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Terms and definitions
          </span>
          <textarea
            value={source}
            {...tourTypeAttr('flashcards.paste-source', 'flashcards')}
            onChange={(event) => setSource(event.target.value)}
            className="mt-1 flex-1 resize-none rounded-xl border border-slate-200 outline-hidden focus:ring-2 focus:ring-rose-500/30"
            style={{
              minHeight: 'min(120px, 30cqh)',
              padding: 'min(10px, 2.5cqmin)',
              fontSize: 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
            placeholder={'hola\thello\nadiós\tgoodbye'}
          />
        </label>

        {preview.error && (
          <p
            className="rounded-xl bg-rose-50 font-medium text-rose-700"
            style={{
              padding: 'min(8px, 2cqmin)',
              fontSize:
                'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {preview.error}
          </p>
        )}

        {source.trim() && preview.result && (
          <div className="rounded-xl border border-slate-200 bg-slate-50">
            <div
              className="flex items-center justify-between border-b border-slate-200 font-bold text-slate-600"
              style={{
                padding: 'min(8px, 2cqmin)',
                fontSize:
                  'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              <span>Preview</span>
              <span>{cards.length} cards</span>
            </div>
            <div
              className="max-h-44 overflow-y-auto"
              style={{ padding: 'min(8px, 2cqmin)' }}
            >
              {cards.slice(0, 8).map((card) => (
                <div
                  key={card.id}
                  className="grid grid-cols-2 border-b border-slate-200 last:border-b-0"
                  style={{
                    gap: 'min(8px, 2cqmin)',
                    paddingBlock: 'min(6px, 1.5cqmin)',
                    fontSize:
                      'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  <span className="truncate font-bold text-slate-800">
                    {card.term}
                  </span>
                  <span className="truncate text-slate-600">
                    {card.definition}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {preview.result?.note && (
          <p
            className="font-medium text-slate-500"
            style={{
              fontSize:
                'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {preview.result.note}
          </p>
        )}

        {preview.result?.warnings.map((warning) => (
          <p
            key={warning}
            className="rounded-xl bg-amber-50 font-medium text-amber-800"
            style={{
              padding: 'min(8px, 2cqmin)',
              fontSize:
                'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {warning}
          </p>
        ))}
      </div>

      <footer
        className="border-t border-slate-200"
        style={{ padding: 'min(12px, 3cqmin)' }}
      >
        <button
          type="button"
          disabled={cards.length === 0}
          {...tourTypeAttr('flashcards.paste-add', 'flashcards')}
          onClick={() => {
            onImport(cards);
            onClose();
          }}
          className="w-full rounded-xl bg-rose-600 font-black text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
          style={{
            padding: 'min(10px, 2.5cqmin)',
            fontSize: 'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Add {cards.length} card{cards.length === 1 ? '' : 's'}
        </button>
      </footer>
    </aside>
  );
};

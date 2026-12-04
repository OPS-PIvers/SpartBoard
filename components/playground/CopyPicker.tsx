import React, { useEffect, useMemo, useState } from 'react';
import { SearchField } from '@/components/common/SearchField';
import type { PieceCopy } from '@/types/sketch';
import {
  type CopyEntry,
  type CopyIndex,
  loadCopyIndex,
} from '@/utils/copyIndex';

export interface CopyPickerValue {
  text: string;
  copy: PieceCopy;
}

interface CopyPickerProps extends CopyPickerValue {
  onChange: (next: CopyPickerValue) => void;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; index: CopyIndex };

const sourceLabel = (copy: PieceCopy): string =>
  copy.source === 'locale'
    ? 'App text'
    : copy.source === 'say-list'
      ? 'Say list'
      : 'New copy';

const sameEntry = (a: CopyPickerValue, e: CopyEntry): boolean =>
  a.copy.source === e.source && a.copy.key === e.key && a.text === e.text;

/** D23 word search for a text Piece: app strings and the Say list, or typed new copy. */
export const CopyPicker: React.FC<CopyPickerProps> = ({
  text,
  copy,
  onChange,
}) => {
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    loadCopyIndex().then(
      (index) => live && setLoad({ status: 'ready', index }),
      () => live && setLoad({ status: 'error' })
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const results = useMemo(
    () => (load.status === 'ready' ? load.index.search(query) : []),
    [load, query]
  );
  const typed = query.replace(/\s+/g, ' ').trim();

  return (
    <div className="flex flex-col gap-2" data-testid="copy-picker">
      <div className="flex items-baseline gap-2 text-xs">
        <span
          className={`font-bold ${copy.source === 'new' ? 'text-amber-700' : 'text-slate-700'}`}
        >
          {sourceLabel(copy)}
        </span>
        {copy.source === 'locale' && (
          <span className="font-mono text-xxs text-slate-500 break-all">
            {copy.key}
          </span>
        )}
      </div>
      <SearchField
        size="sm"
        value={query}
        onChange={setQuery}
        placeholder="Search app text"
        ariaLabel="Search app text"
      />
      {load.status === 'loading' && typed && (
        <p className="text-xs text-slate-500">Loading app text</p>
      )}
      {load.status === 'error' && (
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <span>App text couldn&apos;t be loaded.</span>
          <button // no-tour-anchor: admin-only Playground tool
            type="button"
            onClick={() => {
              setLoad({ status: 'loading' });
              setAttempt((n) => n + 1);
            }}
            className="font-bold text-brand-blue-primary hover:underline"
          >
            Try again
          </button>
        </div>
      )}
      {typed && (
        <ul
          className="flex flex-col divide-y divide-slate-100 border-y border-slate-100 max-h-80 overflow-y-auto"
          aria-label="Matching text"
        >
          {results.map((entry) => {
            const selected = sameEntry({ text, copy }, entry);
            return (
              <li key={`${entry.source}:${entry.key}:${entry.text}`}>
                <button // no-tour-anchor: admin-only Playground tool
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    onChange({
                      text: entry.text,
                      copy: { source: entry.source, key: entry.key },
                    })
                  }
                  className={`flex w-full flex-col items-start gap-0.5 px-2 py-2 text-left ${
                    selected
                      ? 'bg-brand-blue-lighter ring-1 ring-inset ring-brand-blue-primary'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-sm text-slate-800 break-words">
                    {entry.text}
                  </span>
                  <span className="font-mono text-xxs text-slate-500 break-all">
                    {entry.source === 'locale' ? entry.key : 'Say list'}
                  </span>
                </button>
              </li>
            );
          })}
          {load.status === 'ready' && !results.length && (
            <li className="px-2 py-2 text-xs text-slate-500">
              No matching app text
            </li>
          )}
          <li>
            <button // no-tour-anchor: admin-only Playground tool
              type="button"
              onClick={() => onChange({ text: typed, copy: { source: 'new' } })}
              className="flex w-full flex-col items-start gap-0.5 px-2 py-2 text-left hover:bg-slate-50"
            >
              <span className="text-sm text-slate-800 break-words">
                {typed}
              </span>
              <span className="text-xxs font-bold text-amber-700">
                Use as new copy
              </span>
            </button>
          </li>
        </ul>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { ChevronDown, Inbox } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SearchField } from '@/components/common/SearchField';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import type { AssignedStatus } from '@/utils/assignedStatus';
import { rowSentence, type PageStatusWord } from './assignedPageWording';
import {
  classTiming,
  defaultClass,
  orderClasses,
  splitRank,
  type SplitClass,
  type SplitView,
} from './assignedSplitModel';
import { Spinner } from '@/components/common/Spinner';

export interface SplitItem {
  id: string;
  title: string;
  status: AssignedStatus;
  /** Newest first within the same rank. */
  sortAt: number;
}

export interface AssignedSplitProps<T extends SplitItem> {
  items: readonly T[];
  /** Every class the items reach, with today's bell. */
  classes: readonly SplitClass[];
  /** Classes with work still open after their period. */
  stillOpen: ReadonlySet<string>;
  nowMs: number;
  loading: boolean;
  /** "Quiz", "Activity" and so on. */
  kindLabel: string;
  searchPlaceholder: string;
  emptyTitle: string;
  emptySub: string;
  tourWidgetType: string;
  /** The right side for one assignment. */
  renderItem: (item: T) => React.ReactNode;
  /** The right side for one class. */
  renderClass: (cls: SplitClass) => React.ReactNode;
  /** Another way a typed query finds an item, such as a student's name; null when it finds none. */
  alsoMatches?: (query: string) => ((item: T) => boolean) | null;
}

const VIEW_KEY = 'spart.assignedView.v1';
const readView = (): SplitView => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'class' ? 'class' : 'quiz';
  } catch {
    return 'quiz';
  }
};
const writeView = (v: SplitView) => {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    // Remembering the view is a convenience only.
  }
};

const WORD_CLASS: Record<PageStatusWord, string> = {
  Open: 'text-emerald-700',
  Paused: 'text-amber-700',
  Closed: 'text-slate-500',
};
const TEXT: React.CSSProperties = {
  fontSize: 'calc(min(13px, 3.8cqmin) * var(--widget-text-scale, 1))',
};
const SMALL: React.CSSProperties = {
  fontSize: 'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
};
const NARROW_HIDE = '[@container(max-width:640px)]:hidden';
const NARROW_ONLY = 'hidden [@container(max-width:640px)]:block';

const Dot: React.FC<{ className: string }> = ({ className }) => (
  <span
    aria-hidden="true"
    className={`shrink-0 rounded-full ${className}`}
    style={{ width: 'min(7px, 1.8cqmin)', height: 'min(7px, 1.8cqmin)' }}
  />
);

/** The Assigned tab: a Quiz or Class list on the left and the picked one's rows on the right. */
export function AssignedSplit<T extends SplitItem>({
  items,
  classes,
  stillOpen,
  nowMs,
  loading,
  kindLabel,
  searchPlaceholder,
  emptyTitle,
  emptySub,
  tourWidgetType,
  renderItem,
  renderClass,
  alsoMatches,
}: AssignedSplitProps<T>): React.ReactElement {
  const [view, setView] = useState<SplitView>(readView);
  const [query, setQuery] = useState('');
  const [pickedItem, setPickedItem] = useState<string | null>(null);
  const [pickedClass, setPickedClass] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(true);

  const ordered = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          splitRank(a.status) - splitRank(b.status) || b.sortAt - a.sortAt
      ),
    [items]
  );
  const q = query.trim().toLowerCase();
  const also = useMemo(
    () => alsoMatches?.(query) ?? null,
    [alsoMatches, query]
  );
  const matching = q
    ? ordered.filter((i) => i.title.toLowerCase().includes(q) || !!also?.(i))
    : ordered;
  const active = matching.filter((i) => i.status.bucket !== 'done');
  const done = matching.filter((i) => i.status.bucket === 'done');
  const classList = useMemo(() => orderClasses(classes), [classes]);

  const item =
    matching.find((i) => i.id === pickedItem) ?? active[0] ?? done[0] ?? null;
  const cls =
    classList.find((c) => c.id === pickedClass) ??
    classList.find((c) => c.id === defaultClass(classList, nowMs)) ??
    null;
  // Pin the shown default so a status change or the bell never swaps the pane mid-task.
  if (item && item.id !== pickedItem) setPickedItem(item.id);
  if (cls && cls.id !== pickedClass) setPickedClass(cls.id);

  const pickView = (v: SplitView) => {
    setView(v);
    writeView(v);
  };

  if (loading && items.length === 0)
    return (
      <div className="flex flex-1 items-center justify-center text-brand-blue-primary/60">
        <Spinner
          size="ml"
          label="Loading"
          style={{ width: 'min(28px, 7cqmin)', height: 'min(28px, 7cqmin)' }}
        />
      </div>
    );
  if (items.length === 0)
    return (
      <ScaledEmptyState icon={Inbox} title={emptyTitle} subtitle={emptySub} />
    );

  const itemButton = (i: T, index: number) => {
    const s = rowSentence(i.status, nowMs);
    const on = item?.id === i.id;
    return (
      <button
        key={i.id}
        type="button"
        onClick={() => setPickedItem(i.id)}
        aria-current={on || undefined}
        {...tourFieldAttr(
          'library-shell.assigned-rail-item',
          tourWidgetType,
          `row-${index + 1}`
        )}
        className={`block w-full rounded-lg text-left transition-colors ${on ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}
        style={{ padding: 'min(8px, 1.8cqmin) min(10px, 2.2cqmin)' }}
      >
        <span
          className={`block [overflow-wrap:anywhere] ${on ? 'font-semibold text-emerald-900' : 'font-medium text-slate-800'}`}
          style={TEXT}
        >
          {i.title}
        </span>
        <span
          className={`flex items-center ${s.word ? WORD_CLASS[s.word] : 'text-brand-blue-primary'}`}
          style={{ ...SMALL, gap: 'min(5px, 1.2cqmin)' }}
        >
          {s.word === 'Open' && <Dot className="bg-current" />}
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {s.lead || s.detail[0] || ''}
            {s.alsoPaused && (
              <span className={WORD_CLASS.Paused}>{` · ${s.alsoPaused}`}</span>
            )}
          </span>
        </span>
      </button>
    );
  };

  const classButton = (c: SplitClass, index: number) => {
    const on = cls?.id === c.id;
    const t = classTiming(c, nowMs);
    const late = stillOpen.has(c.id);
    return (
      <button
        key={c.id}
        type="button"
        onClick={() => setPickedClass(c.id)}
        aria-current={on || undefined}
        {...tourFieldAttr(
          'library-shell.assigned-rail-item',
          tourWidgetType,
          `row-${index + 1}`
        )}
        className={`block w-full rounded-lg text-left transition-colors ${on ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}
        style={{ padding: 'min(8px, 1.8cqmin) min(10px, 2.2cqmin)' }}
      >
        <span
          className={`block [overflow-wrap:anywhere] ${on ? 'font-semibold text-emerald-900' : 'font-medium text-slate-800'}`}
          style={TEXT}
        >
          {c.label}
        </span>
        {(late || t.text) && (
          <span
            className={`flex items-center ${late ? 'font-semibold text-amber-700' : on ? 'text-emerald-700' : 'text-slate-500'}`}
            style={{ ...SMALL, gap: 'min(5px, 1.2cqmin)' }}
          >
            {late && <Dot className="bg-amber-500" />}
            {late ? 'Still open' : t.text}
          </span>
        )}
      </button>
    );
  };

  const switcher = (
    <div
      role="group"
      aria-label="View by"
      className="flex rounded-xl bg-slate-100"
      style={{ padding: 'min(4px, 1cqmin)' }}
    >
      {(['quiz', 'class'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => pickView(v)}
          {...tourFieldAttr('library-shell.assigned-view', tourWidgetType, v)}
          className={`flex-1 rounded-lg font-semibold transition-colors ${view === v ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          style={{ ...TEXT, padding: 'min(6px, 1.4cqmin)' }}
        >
          {v === 'quiz' ? kindLabel : 'Class'}
        </button>
      ))}
    </div>
  );

  const rail =
    view === 'quiz' ? (
      <>
        {q && matching.length === 0 && (
          <p
            className="text-slate-500"
            style={{ ...SMALL, padding: 'min(8px, 1.8cqmin)' }}
          >
            No matches
          </p>
        )}
        <div className="flex flex-col" style={{ gap: 'min(2px, 0.5cqmin)' }}>
          {active.map((i, n) => itemButton(i, n))}
        </div>
        {done.length > 0 && (
          <>
            <button
              type="button"
              aria-expanded={showDone || !!q}
              onClick={() => setShowDone(!showDone)}
              {...tourFieldAttr(
                'library-shell.assigned-done-section',
                tourWidgetType,
                'done'
              )}
              className="flex items-center font-semibold text-slate-500 hover:text-slate-700"
              style={{
                ...SMALL,
                gap: 'min(4px, 1cqmin)',
                padding: 'min(8px, 1.8cqmin) min(10px, 2.2cqmin) 0',
              }}
            >
              Finished ({done.length})
              <ChevronDown
                aria-hidden="true"
                className={`transition-transform ${showDone || q ? 'rotate-180' : ''}`}
                style={{
                  width: 'min(13px, 3.6cqmin)',
                  height: 'min(13px, 3.6cqmin)',
                }}
              />
            </button>
            {(showDone || !!q) && (
              <div
                className="flex flex-col"
                style={{ gap: 'min(2px, 0.5cqmin)' }}
              >
                {done.map((i, n) => itemButton(i, active.length + n))}
              </div>
            )}
          </>
        )}
      </>
    ) : (
      <div className="flex flex-col" style={{ gap: 'min(2px, 0.5cqmin)' }}>
        {classList.map(classButton)}
      </div>
    );

  // Narrow widgets and phones pick from a list at the top instead of the side list.
  const narrowPick =
    view === 'quiz' ? (
      <select
        value={item?.id ?? ''}
        onChange={(e) => setPickedItem(e.target.value)}
        aria-label={kindLabel}
        {...tourTypeAttr('library-shell.assigned-rail-select', tourWidgetType)}
        className="w-full rounded-lg border border-slate-200 bg-white text-slate-800"
        style={{ ...TEXT, padding: 'min(8px, 1.8cqmin)' }}
      >
        {[...active, ...done].map((i) => (
          <option key={i.id} value={i.id}>
            {i.title}
          </option>
        ))}
      </select>
    ) : (
      <select
        value={cls?.id ?? ''}
        onChange={(e) => setPickedClass(e.target.value)}
        aria-label="Class"
        {...tourTypeAttr('library-shell.assigned-rail-select', tourWidgetType)}
        className="w-full rounded-lg border border-slate-200 bg-white text-slate-800"
        style={{ ...TEXT, padding: 'min(8px, 1.8cqmin)' }}
      >
        {classList.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
            {stillOpen.has(c.id) ? ' · Still open' : ''}
          </option>
        ))}
      </select>
    );

  const pane =
    view === 'quiz' ? (
      item && renderItem(item)
    ) : cls ? (
      renderClass(cls)
    ) : (
      <ScaledEmptyState icon={Inbox} title="No classes yet" subtitle="" />
    );

  return (
    <div className="flex min-h-0 flex-1 [@container(max-width:640px)]:flex-col">
      <aside
        className="flex w-[min(280px,34cqw)] shrink-0 flex-col overflow-y-auto border-r border-slate-200 [@container(max-width:640px)]:w-auto [@container(max-width:640px)]:border-b [@container(max-width:640px)]:border-r-0"
        style={{
          gap: 'min(6px, 1.4cqmin)',
          padding: 'min(10px, 2.2cqmin)',
        }}
      >
        {switcher}
        {view === 'quiz' && (
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={searchPlaceholder}
            anchor={tourTypeAttr(
              'library-shell.assigned-search',
              tourWidgetType
            )}
            size="scaled"
          />
        )}
        <div className={NARROW_ONLY}>{narrowPick}</div>
        <div
          className={`flex flex-col ${NARROW_HIDE}`}
          style={{ gap: 'min(6px, 1.4cqmin)' }}
        >
          {rail}
        </div>
      </aside>
      <section
        className="min-w-0 flex-1 overflow-y-auto"
        style={{
          padding: 'min(12px, 2.6cqmin) min(16px, 3.4cqmin) 16px',
        }}
      >
        {pane}
      </section>
    </div>
  );
}

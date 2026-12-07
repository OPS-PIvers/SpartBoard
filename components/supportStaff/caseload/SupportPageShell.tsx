import React, { useState } from 'react';
import { ArrowLeft, Loader2, UsersRound } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { SearchField } from '@/components/common/SearchField';
import { CaseloadMessage } from './CaseloadMessage';

export interface SupportRailStudent {
  id: string;
  /** "Last, First". */
  name: string;
  hasNew: boolean;
}

export interface SupportTab<T extends string> {
  id: T;
  label: string;
}

export interface SupportPageAnchors {
  close: TourAnchorAttrs;
  retry: TourAnchorAttrs;
  search: TourAnchorAttrs;
  student: (index: number) => TourAnchorAttrs;
  tab: (id: string) => TourAnchorAttrs;
}

interface SupportPageShellProps<T extends string> {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  status: 'off' | 'loading' | 'error' | 'ready';
  onRetry: () => void;
  onClose: () => void;
  /** Shown when the page is switched off, fails to load, or has no students. */
  messages: {
    off: string;
    error: string;
    empty: { title: string; body: string };
  };
  students: SupportRailStudent[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  tabs: SupportTab<T>[];
  tab: T;
  onTab: (tab: T) => void;
  /** Under the selected student's name: their Classes, and a Class filter where there is one. */
  subhead?: React.ReactNode;
  /** The panel fills the page's height and scrolls itself (the Courses tab). */
  fillPanel?: boolean;
  anchors: SupportPageAnchors;
  /** A first rail entry for a page about every student; selected, it replaces the student's tabs. */
  home?: {
    label: string;
    anchor: TourAnchorAttrs;
    selected: boolean;
    onSelect: () => void;
    content: React.ReactNode;
  };
  /** The selected tab's panel. */
  children: React.ReactNode;
}

const PHONE = '(max-width: 767px)';

/** The two-pane page Caseload and Student supports share: a student rail, and tabs for the selected student (CASELOAD_REDESIGN.md C2 to C4, C19). */
export function SupportPageShell<T extends string>({
  title,
  icon: Icon,
  status,
  onRetry,
  onClose,
  messages,
  students,
  selectedId,
  onSelect,
  tabs,
  tab,
  onTab,
  subhead,
  fillPanel = false,
  anchors,
  home,
  children,
}: SupportPageShellProps<T>) {
  const [query, setQuery] = useState('');
  // Phones show one pane at a time: the rail, then the student. A home page opens first.
  const [onStudent, setOnStudent] = useState(home?.selected ?? false);
  const q = query.trim().toLowerCase();
  const shown = q
    ? students.filter((s) => s.name.toLowerCase().includes(q))
    : students;
  const selected = home?.selected
    ? undefined
    : students.find((s) => s.id === selectedId);
  const phoneBack = () =>
    onStudent && window.matchMedia(PHONE).matches
      ? setOnStudent(false)
      : onClose();

  let body: React.ReactNode;
  if (status === 'off') {
    body = <CaseloadMessage title={messages.off} />;
  } else if (status === 'loading') {
    body = (
      <div className="flex flex-1 justify-center py-16">
        <Loader2
          className="h-6 w-6 animate-spin text-brand-blue-primary"
          aria-label="Loading"
        />
      </div>
    );
  } else if (status === 'error') {
    body = (
      <CaseloadMessage
        title={messages.error}
        action={{ label: 'Try again', onClick: onRetry, anchor: anchors.retry }}
      />
    );
  } else if (students.length === 0) {
    body = (
      <CaseloadMessage
        title={messages.empty.title}
        body={messages.empty.body}
      />
    );
  } else {
    body = (
      <>
        <nav
          aria-label="Students"
          className={`w-full shrink-0 flex-col border-r border-slate-200 bg-white md:flex md:w-72 ${
            onStudent ? 'hidden' : 'flex'
          }`}
        >
          <div className="border-b border-slate-200 p-3">
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="Search students"
              anchor={anchors.search}
              size="md"
            />
          </div>
          <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto pb-24">
            {home && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    home.onSelect();
                    setOnStudent(true);
                  }}
                  aria-current={home.selected ? 'true' : undefined}
                  {...home.anchor}
                  className={`flex min-h-[44px] w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary ${
                    home.selected
                      ? 'bg-brand-blue-primary text-white'
                      : 'text-slate-800 hover:bg-brand-blue-lighter/50'
                  }`}
                >
                  <UsersRound aria-hidden className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1 break-words">
                    {home.label}
                  </span>
                </button>
              </li>
            )}
            {shown.map((s, i) => {
              const current = s.id === selected?.id;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(s.id);
                      setOnStudent(true);
                    }}
                    aria-current={current ? 'true' : undefined}
                    {...anchors.student(i)}
                    className={`flex min-h-[44px] w-full items-center gap-2 px-4 py-2.5 text-left text-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary ${
                      current
                        ? 'bg-brand-blue-primary font-semibold text-white'
                        : 'font-medium text-slate-800 hover:bg-brand-blue-lighter/50'
                    }`}
                  >
                    <span className="min-w-0 flex-1 break-words">{s.name}</span>
                    {s.hasNew && (
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          current ? 'bg-white' : 'bg-brand-blue-primary'
                        }`}
                        role="img"
                        aria-label="New"
                      />
                    )}
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && (
              <li className="px-4 py-3 text-sm text-slate-500">
                No students match.
              </li>
            )}
          </ul>
        </nav>
        <main
          className={`min-w-0 flex-1 flex-col md:flex ${
            fillPanel ? 'overflow-hidden' : 'overflow-y-auto pb-24'
          } ${onStudent ? 'flex' : 'hidden'}`}
        >
          {home?.selected && (
            <div className="flex w-full flex-col gap-4 px-4 py-5 md:px-8">
              <h2 className="text-xl font-bold text-slate-900">{home.label}</h2>
              {home.content}
            </div>
          )}
          {selected && (
            <div
              className={`flex w-full flex-col gap-4 px-4 py-5 md:px-8 ${
                fillPanel ? 'min-h-0 flex-1' : ''
              }`}
            >
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                <h2 className="min-w-0 break-words text-xl font-bold text-slate-900">
                  {selected.name}
                </h2>
                {subhead}
              </div>
              <div
                role="tablist"
                aria-label={selected.name}
                className="flex gap-4 overflow-x-auto border-b border-slate-200 md:gap-6"
              >
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    id={`support-tab-${t.id}`}
                    aria-selected={tab === t.id}
                    aria-controls="support-tab-panel"
                    onClick={() => onTab(t.id)}
                    {...anchors.tab(t.id)}
                    className={`-mb-px min-h-[44px] shrink-0 whitespace-nowrap border-b-2 px-0.5 text-sm font-semibold focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
                      tab === t.id
                        ? 'border-brand-blue-primary text-brand-blue-dark'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div
                id="support-tab-panel"
                role="tabpanel"
                aria-labelledby={`support-tab-${tab}`}
                className={fillPanel ? 'flex min-h-0 flex-1 flex-col' : ''}
              >
                {children}
              </div>
            </div>
          )}
        </main>
      </>
    );
  }

  return (
    <div
      className="fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-page-title"
    >
      <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16">
        <button
          type="button"
          onClick={phoneBack}
          {...anchors.close}
          className="relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20"
          aria-label="Back"
          title="Back"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <Icon className="hidden h-5 w-5 text-white/70 md:block" aria-hidden />
        <h1 id="support-page-title" className="text-base font-bold md:text-lg">
          {title}
        </h1>
      </header>
      <div className="flex min-h-0 flex-1">{body}</div>
    </div>
  );
}

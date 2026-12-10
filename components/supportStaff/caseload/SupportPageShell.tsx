import React, { useState } from 'react';
import { ArrowLeft, Loader2, UsersRound } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { SearchField } from '@/components/common/SearchField';
import { EditorTabs } from '@/components/common/EditorTabs';
import {
  PageNavButton,
  PageNavRail,
  PageNavSeparator,
  type PageNavStatus,
  type PageNavStatusStyle,
} from '@/components/common/PageNavRail';
import { CaseloadMessage } from './CaseloadMessage';

export interface SupportRailStudent {
  id: string;
  /** "Last, First". */
  name: string;
  hasNew: boolean;
  /** What the student is doing now; lower rank needs an adult sooner. */
  status?: PageNavStatus & { rank: number };
}

/** How the rail shows status: a line under the name, a tag at the end, or rows grouped by status. */
export type SupportRailLayout = 'line' | 'badge' | 'grouped';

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
  railLayout?: SupportRailLayout;
  /** The selected tab's panel. */
  children: React.ReactNode;
}

interface RailGroup {
  label: string;
  tone: PageNavStatus['tone'] | null;
  students: SupportRailStudent[];
}

/** Students grouped by status, the ones that need an adult first; the rest keep A to Z. */
const groupByStatus = (students: SupportRailStudent[]): RailGroup[] => {
  const groups = new Map<string, RailGroup & { rank: number }>();
  for (const s of students) {
    const key = s.status?.label ?? '';
    const g = groups.get(key) ?? {
      label: s.status?.label ?? 'Other students',
      tone: s.status?.tone ?? null,
      rank: s.status?.rank ?? Number.MAX_SAFE_INTEGER,
      students: [],
    };
    g.students.push(s);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank);
};

const RAIL_STATUS_STYLE: Record<SupportRailLayout, PageNavStatusStyle> = {
  line: 'line',
  badge: 'badge',
  grouped: 'icon',
};

const GROUP_TONE: Record<PageNavStatus['tone'], string> = {
  alert: 'text-amber-800',
  live: 'text-emerald-700',
  quiet: 'text-slate-500',
};

const PHONE = '(max-width: 767px)';

/** The brand bar across the top of Caseload and Student supports. */
export const SupportPageHeader: React.FC<{
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  onBack: () => void;
  anchor: TourAnchorAttrs;
  /** Right side of the bar. */
  actions?: React.ReactNode;
}> = ({ title, icon: Icon, onBack, anchor, actions }) => (
  <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16">
    <button
      type="button"
      onClick={onBack}
      {...anchor}
      className="relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20"
      aria-label="Back"
      title="Back"
    >
      <ArrowLeft className="h-5 w-5" aria-hidden />
    </button>
    <Icon className="hidden h-5 w-5 text-white/70 md:block" aria-hidden />
    <h1
      id="support-page-title"
      className="min-w-0 flex-1 text-base font-bold md:text-lg"
    >
      {title}
    </h1>
    {actions}
  </header>
);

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
  railLayout = 'line',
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
        <PageNavRail
          label="Students"
          phone="column"
          className={onStudent ? 'max-md:hidden' : ''}
          header={
            <div className="px-3 pt-3">
              <SearchField
                value={query}
                onChange={setQuery}
                placeholder="Search students"
                anchor={anchors.search}
                size="md"
              />
            </div>
          }
        >
          {home && (
            <>
              <PageNavButton
                label={home.label}
                icon={UsersRound}
                selected={home.selected}
                onClick={() => {
                  home.onSelect();
                  setOnStudent(true);
                }}
                anchor={home.anchor}
                nowrapOnPhone={false}
              />
              <PageNavSeparator />
            </>
          )}
          {(() => {
            const row = (s: SupportRailStudent, i: number) => (
              <PageNavButton
                key={s.id}
                label={s.name}
                selected={s.id === selected?.id}
                onClick={() => {
                  onSelect(s.id);
                  setOnStudent(true);
                }}
                anchor={anchors.student(i)}
                dot={s.hasNew}
                nowrapOnPhone={false}
                status={s.status}
                statusStyle={RAIL_STATUS_STYLE[railLayout]}
              />
            );
            if (railLayout !== 'grouped' || !shown.some((s) => s.status))
              return shown.map(row);
            let i = 0;
            return groupByStatus(shown).map((g) => (
              <div
                key={g.label}
                role="group"
                aria-label={g.label}
                className="flex flex-col gap-0.5 pb-2"
              >
                <p
                  className={`flex items-center justify-between px-3 pb-1 pt-1 text-xs font-bold ${
                    g.tone ? GROUP_TONE[g.tone] : 'text-slate-500'
                  }`}
                >
                  <span>{g.label}</span>
                  <span className="tabular-nums">{g.students.length}</span>
                </p>
                {g.students.map((s) => row(s, i++))}
              </div>
            ));
          })()}
          {shown.length === 0 && (
            <p className="px-3 py-2 text-sm text-slate-500">
              No students match.
            </p>
          )}
        </PageNavRail>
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
              <EditorTabs
                variant="underline"
                ariaLabel={selected.name}
                tabs={tabs.map((t) => ({
                  key: t.id,
                  label: t.label,
                  anchor: anchors.tab(t.id),
                }))}
                value={tab}
                onChange={onTab}
                tabId={(id) => `support-tab-${id}`}
                panelId={() => 'support-tab-panel'}
              />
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
      <SupportPageHeader
        title={title}
        icon={Icon}
        onBack={phoneBack}
        anchor={anchors.close}
      />
      <div className="flex min-h-0 flex-1">{body}</div>
    </div>
  );
}

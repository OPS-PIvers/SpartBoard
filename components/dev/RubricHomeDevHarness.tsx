// DEV-only prototypes of a home for the rubric library (/rubric-home-dev?option=a|b|c&edit=1).
import React, { useState } from 'react';
import {
  ArrowLeft,
  ClipboardCheck,
  ClipboardList,
  Copy,
  FilePlus2,
  Library,
  Pencil,
  Printer,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Rubric, RubricLevelOrder, WidgetType } from '@/types';
import { TOOLS } from '@/config/tools';
import { LibraryShell } from '@/components/common/library/LibraryShell';
import { LibraryToolbar } from '@/components/common/library/LibraryToolbar';
import { LibraryGrid } from '@/components/common/library/LibraryGrid';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';
import type {
  LibrarySortDir,
  LibraryTab,
} from '@/components/common/library/types';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { Modal } from '@/components/common/Modal';
import { RubricTableModal } from '@/components/widgets/QuizWidget/components/RubricTableModal';
import { rubricTotalPoints } from '@/utils/rubricPoints';

const DAY = 86_400_000;
const NOW = Date.now();

const levels = (id: string, names: string[]) =>
  names.map((label, i) => ({
    id: `${id}-l${i}`,
    label,
    points: i + 1,
    description: '',
  }));

const FOUR = ['Beginning', 'Developing', 'Proficient', 'Advanced'];

const criteria = (id: string, names: string[], descriptions: string[][]) =>
  names.map((name, i) => ({
    id: `${id}-c${i}`,
    name,
    levels: levels(`${id}-c${i}`, FOUR).map((l, j) => ({
      ...l,
      description: descriptions[i]?.[j] ?? '',
    })),
  }));

const ESSAY: Rubric = {
  id: 'r1',
  title: 'Argument Essay',
  createdAt: NOW - 40 * DAY,
  updatedAt: NOW - 2 * DAY,
  criteria: criteria(
    'r1',
    ['Claim', 'Evidence', 'Reasoning', 'Counterclaim', 'Conventions'],
    [
      [
        'Claim is missing or unclear.',
        'Claim is stated but vague.',
        'Claim is clear and arguable.',
        'Claim is precise and sets up the whole essay.',
      ],
      [
        'Little or no evidence.',
        'Some evidence, loosely tied to the claim.',
        'Relevant evidence supports the claim.',
        'Strong, varied evidence from several sources.',
      ],
      [
        'Evidence is not explained.',
        'Some explanation of the evidence.',
        'Explains how the evidence supports the claim.',
        'Insightful reasoning that links every piece of evidence.',
      ],
      [
        'No counterclaim.',
        'Counterclaim is named.',
        'Counterclaim is named and answered.',
        'Counterclaim is answered with evidence.',
      ],
      [
        'Errors make the essay hard to read.',
        'Several errors distract the reader.',
        'Few errors.',
        'Nearly error free.',
      ],
    ]
  ),
};

const simple = (
  id: string,
  title: string,
  names: string[],
  days: number
): Rubric => ({
  id,
  title,
  createdAt: NOW - (days + 30) * DAY,
  updatedAt: NOW - days * DAY,
  criteria: criteria(id, names, []),
});

const RUBRICS: Rubric[] = [
  {
    ...simple(
      'r0',
      'AP Speaking - Project Presentation Rubric',
      ['Delivery', 'Content', 'Vocabulary', 'Grammar', 'Visuals'],
      0
    ),
  },
  ESSAY,
  simple(
    'r2',
    'Lab Report',
    ['Question', 'Hypothesis', 'Procedure', 'Data', 'Conclusion', 'Sources'],
    5
  ),
  simple(
    'r3',
    'Unit 1 & 2 DBQ Scoring Guide',
    ['Thesis', 'Context', 'Evidence', 'Analysis'],
    31
  ),
  simple(
    'r4',
    '3rd grade opinion writing',
    ['Opinion', 'Reasons', 'Linking words', 'Ending', 'Spelling'],
    41
  ),
  simple(
    'r5',
    'Socratic Seminar Participation (Semester 2)',
    ['Speaking', 'Listening', 'Text references'],
    60
  ),
  simple(
    'r6',
    'Group Project Teamwork',
    ['Shares work', 'Meets deadlines'],
    75
  ),
];

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });

const subtitle = (r: Rubric) =>
  `${r.criteria.length} categories · ${rubricTotalPoints(r)} points · Updated ${fmtDate(r.updatedAt)}`;

const noop = () => undefined;

/** Search, sort and rows shared by every option. */
const useRubricList = () => {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: LibrarySortDir }>({
    key: 'updated',
    dir: 'desc',
  });
  const q = search.trim().toLowerCase();
  const items = RUBRICS.filter((r) => r.title.toLowerCase().includes(q)).sort(
    (a, b) => {
      const cmp =
        sort.key === 'title'
          ? a.title.localeCompare(b.title)
          : a.updatedAt - b.updatedAt;
      return sort.dir === 'asc' ? cmp : -cmp;
    }
  );
  const toolbar = (
    <LibraryToolbar
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search rubrics"
      sort={sort}
      sortOptions={[
        { key: 'updated', label: 'Last updated', defaultDir: 'desc' },
        { key: 'title', label: 'Title' },
      ]}
      onSortChange={setSort}
    />
  );
  return { items, toolbar };
};

const RubricRows: React.FC<{
  items: Rubric[];
  onOpen: (r: Rubric) => void;
  tourWidgetType?: string;
}> = ({ items, onOpen, tourWidgetType }) => (
  <LibraryGrid<Rubric>
    items={items}
    getId={(r) => r.id}
    layout="list"
    dragDisabled
    renderCard={(r, index) => (
      <LibraryItemCard<Rubric>
        key={r.id}
        id={r.id}
        title={r.title}
        subtitle={subtitle(r)}
        tourIndex={index}
        tourWidgetType={tourWidgetType}
        thumbnail={
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-blue-lighter">
            <ClipboardCheck className="h-4.5 w-4.5 text-brand-blue-primary" />
          </div>
        }
        primaryAction={{
          label: 'Edit',
          icon: Pencil,
          onClick: () => onOpen(r),
        }}
        secondaryActions={[
          { id: 'print', label: 'Print', icon: Printer, onClick: noop },
          { id: 'share', label: 'Share', icon: Share2, onClick: noop },
          { id: 'duplicate', label: 'Duplicate', icon: Copy, onClick: noop },
          {
            id: 'delete',
            label: 'Delete',
            icon: Trash2,
            destructive: true,
            onClick: noop,
          },
        ]}
        viewMode="list"
        sortable={false}
        onClick={() => onOpen(r)}
      />
    )}
  />
);

const NEW_RUBRIC = { label: 'New rubric', icon: FilePlus2, onClick: noop };
const IMPORT = {
  label: 'Import',
  icon: Upload,
  onClick: noop,
  menuItems: [
    { id: 'csv', label: 'CSV file', onClick: noop },
    { id: 'link', label: 'Share link', onClick: noop },
  ],
};

/** The one rubric editor, opened from any home. */
const Editor: React.FC<{ rubric: Rubric; onClose: () => void }> = ({
  rubric,
  onClose,
}) => {
  const [order, setOrder] = useState<RubricLevelOrder>('high-first');
  return (
    <RubricTableModal
      rubric={rubric}
      order={order}
      onOrderChange={() =>
        setOrder((o) => (o === 'high-first' ? 'low-first' : 'high-first'))
      }
      scores={new Map()}
      onClose={onClose}
      onSave={() => Promise.resolve()}
      editStructure
    />
  );
};

const Board: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="relative h-screen [height:100dvh] w-full overflow-hidden bg-slate-700">
    {children}
  </div>
);

/** A: a Rubrics row in the sidebar menu opens this window, like Boards. */
const OptionA: React.FC<{ onOpen: (r: Rubric) => void }> = ({ onOpen }) => {
  const { items, toolbar } = useRubricList();
  return (
    <Board>
      <Modal
        isOpen
        onClose={noop}
        title="Rubrics"
        maxWidth="max-w-3xl"
        contentClassName="px-6 pb-6"
      >
        <div className="flex flex-wrap items-center gap-2 pb-3">
          <div className="min-w-0 basis-full sm:basis-0 sm:grow">{toolbar}</div>
          <button
            type="button"
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4" /> Import
          </button>
          <button
            type="button"
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-blue-primary px-3 py-2 text-sm font-bold text-white hover:bg-brand-blue-dark"
          >
            <FilePlus2 className="h-4 w-4" /> New rubric
          </button>
        </div>
        <div style={{ containerType: 'inline-size' }}>
          <RubricRows items={items} onOpen={onOpen} />
        </div>
      </Modal>
    </Board>
  );
};

const NAV: { id: string; label: string; type?: WidgetType }[] = [
  { id: 'assigned', label: 'Assigned' },
  { id: 'quiz', label: 'Quizzes', type: 'quiz' },
  { id: 'video-activity', label: 'Video Activities', type: 'video-activity' },
  {
    id: 'guided-learning',
    label: 'Guided Learning',
    type: 'guided-learning',
  },
  { id: 'flashcards', label: 'Flashcards', type: 'flashcards' },
  { id: 'miniApp', label: 'Mini Apps', type: 'miniApp' },
  { id: 'activity-wall', label: 'Activity Walls', type: 'activity-wall' },
  { id: 'writing', label: 'Writing', type: 'writing' },
  { id: 'banks', label: 'Question banks' },
  { id: 'rubrics', label: 'Rubrics' },
];

/** B: one full Library page (replaces the Assignments hub), Rubrics selected. */
const OptionB: React.FC<{ onOpen: (r: Rubric) => void }> = ({ onOpen }) => {
  const { items, toolbar } = useRubricList();
  const [active, setActive] = useState('rubrics');
  return (
    <div className="fixed inset-0 flex flex-col bg-slate-50">
      <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16">
        <button
          type="button"
          className="relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20"
          aria-label="Back to board"
          title="Back to board"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <Library className="hidden h-5 w-5 text-white/70 md:block" />
        <h1 className="text-base font-bold md:text-lg">Library</h1>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav className="hidden w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-slate-200 bg-white px-2 pb-6 pt-3 md:flex">
          {NAV.map((item, i) => {
            const tool = item.type
              ? TOOLS.find((t) => t.type === item.type)
              : undefined;
            const Icon =
              tool?.icon ??
              (item.id === 'assigned'
                ? ClipboardList
                : item.id === 'rubrics'
                  ? ClipboardCheck
                  : Library);
            const color = item.type
              ? LIBRARY_HEADER_ACCENTS[item.type]
              : undefined;
            const selected = active === item.id;
            return (
              <React.Fragment key={item.id}>
                {i === 1 && <div className="mx-3 my-2 h-px bg-slate-200" />}
                {item.id === 'banks' && (
                  <div className="mx-3 my-2 h-px bg-slate-200" />
                )}
                <button
                  type="button"
                  onClick={() => setActive(item.id)}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-semibold ${
                    selected
                      ? 'bg-brand-blue-primary text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon
                    className="h-4 w-4 shrink-0"
                    style={selected ? undefined : { color }}
                  />
                  <span className="grow">{item.label}</span>
                  {item.id === 'rubrics' && (
                    <span
                      className={`text-xs font-bold ${selected ? 'text-white/80' : 'text-slate-400'}`}
                    >
                      {RUBRICS.length}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-3 px-4 pt-4 md:px-6 md:pt-6">
            <h2 className="grow text-lg font-bold text-slate-800">Rubrics</h2>
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-4 w-4" /> Import
            </button>
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-lg bg-brand-blue-primary px-3 py-2 text-sm font-bold text-white hover:bg-brand-blue-dark"
            >
              <FilePlus2 className="h-4 w-4" /> New rubric
            </button>
          </div>
          <div className="px-4 pt-3 md:px-6">{toolbar}</div>
          <div
            className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-2 md:px-6"
            style={{ containerType: 'inline-size' }}
          >
            <RubricRows items={items} onOpen={onOpen} />
          </div>
        </main>
      </div>
    </div>
  );
};

/** C: a Rubrics tab inside the libraries that use rubrics (Writing shown). */
const OptionC: React.FC<{ onOpen: (r: Rubric) => void }> = ({ onOpen }) => {
  const { items, toolbar } = useRubricList();
  const [tab, setTab] = useState<LibraryTab>('banks');
  return (
    <Board>
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-white shadow-2xl"
        style={{
          width: 'min(760px, 94vw)',
          height: 'min(540px, 86vh)',
          containerType: 'size',
        }}
      >
        <LibraryShell
          widgetLabel="Writing"
          widgetType="writing"
          tab={tab}
          onTabChange={setTab}
          counts={{ library: 9, banks: RUBRICS.length, active: 4 }}
          tabLabels={{ banks: 'Rubrics' }}
          assignedLayout
          primaryAction={
            tab === 'banks'
              ? NEW_RUBRIC
              : { label: 'New', icon: FilePlus2, onClick: noop }
          }
          secondaryActions={[IMPORT]}
          toolbarSlot={tab === 'banks' ? toolbar : undefined}
        >
          {tab === 'banks' && (
            <RubricRows
              items={items}
              onOpen={onOpen}
              tourWidgetType="writing"
            />
          )}
        </LibraryShell>
      </div>
    </Board>
  );
};

export const RubricHomeDevHarness: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const option = params.get('option') ?? 'a';
  const [editing, setEditing] = useState<Rubric | null>(
    params.get('edit') === '1' ? ESSAY : null
  );
  const View = option === 'b' ? OptionB : option === 'c' ? OptionC : OptionA;
  return (
    <>
      <View onOpen={setEditing} />
      {editing && <Editor rubric={editing} onClose={() => setEditing(null)} />}
    </>
  );
};

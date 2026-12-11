// Full rubric as a table, opened from the grader's rubric panel; picks are highlighted and the rubric can be edited in place.
import { Button } from '@/components/common/Button';
import React, { useContext, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Pencil,
  Plus,
  Printer,
  Settings,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Rubric,
  RubricCriterion,
  RubricLevel,
  RubricLevelOrder,
  WrittenAnswerRubricScore,
} from '@/types';
import { Modal } from '@/components/common/Modal';
import { FullscreenToggleButton } from '@/components/common/FullscreenToggleButton';
import {
  OverflowMenu,
  type OverflowMenuItem,
} from '@/components/common/OverflowMenu';
import {
  tourFieldAttr,
  tourTypeAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import { RubricGuideExamples } from '@/components/quiz/RubricGuideExamples';
import { RubricScaleTable } from '@/components/quiz/RubricScaleTable';
import { scaleErrors } from '@/utils/rubricValidate';
import {
  criterionMaxPoints,
  orderRubricLevels,
  RUBRIC_MAX_LEVELS,
  RUBRIC_MIN_LEVELS,
  plainScale,
  rubricConverts,
  rubricMaxPoints,
  RubricSaveCancelled,
  scaleRows,
  withFittedScale,
  rubricScoreToScore,
  rubricTotalPoints,
} from '@/utils/rubricPoints';
import { isScoringGuide, newGuideRow } from '@/utils/rubricGuide';
import { formatScore } from '@/utils/formatScore';
import {
  GuideRowFields,
  RubricTemplateSwitch,
  type GuideFieldAnchor,
} from './RubricGuideFields';
import { useRubricTemplateSwitch } from '@/hooks/useRubricTemplateSwitch';
import { AuthContext } from '@/context/AuthContextValue';
import { useIsMobile } from '@/hooks/useIsMobile';
import { printRubric } from '@/utils/rubricPrint';
import { IconButton } from '@/components/common/IconButton';

interface RubricTableModalProps {
  rubric: Rubric;
  order: RubricLevelOrder;
  onOrderChange: () => void;
  scores: Map<string, WrittenAnswerRubricScore>;
  onClose: () => void;
  /** Saves an edited rubric; the Edit button shows only when this is given. */
  onSave?: (rubric: Rubric) => Promise<void>;
  /** Opens straight into editing; Cancel and Save then close the table. */
  initialEditing?: boolean;
  /** Lets editing add and remove criteria and levels. */
  editStructure?: boolean;
  /** Lets editing add and remove levels only, keeping the criteria fixed. */
  editLevels?: boolean;
  saveLabel?: string;
  /** A student reading their own scored rubric: their score is labeled for them and printing is off. */
  forStudent?: boolean;
  /** The host owns the draft: the table always edits it and the host supplies the toolbar and footer. */
  /** Renders as the content of a page instead of a window; the header's back arrow closes it. */
  asPage?: { backLabel: string };
  controlled?: {
    draft: Rubric;
    setDraft: React.Dispatch<React.SetStateAction<Rubric>>;
    toolbar?: ReactNode;
    belowTable?: ReactNode;
    footer: ReactNode;
    /** Other rubrics to load, in a menu beside the title; the title then renames from a pencil. */
    picker?: OverflowMenuItem[];
    /** Bumped when the host loads another rubric into the draft. */
    loadKey?: number;
    /** Import in the action row above the table. */
    onImport?: () => void;
    /** Rows of the action row's Share menu. */
    share?: OverflowMenuItem[];
    /** Rows of the Settings menu between Print and the level order. */
    settings?: OverflowMenuItem[];
  };
}

const pts = (n: number) => `${n} pt${n === 1 ? '' : 's'}`;

/** Column labels when every criterion uses the same level names in the same order. */
const sharedLabels = (rows: RubricLevel[][]): string[] | null => {
  const first = rows[0]?.map((l) => l.label.trim());
  if (!first?.length) return null;
  return rows.every(
    (r) =>
      r.length === first.length &&
      r.every((l, i) => l.label.trim() === first[i])
  )
    ? first
    : null;
};

/** Criteria whose levels share a points value; levels must differ to be told apart. */
const duplicatePointCriteria = (rubric: Rubric): Set<string> =>
  new Set(
    rubric.criteria
      .filter(
        (c) => new Set(c.levels.map((l) => l.points)).size !== c.levels.length
      )
      .map((c) => c.id)
  );

const removeButton =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-brand-red-primary focus-visible:outline-2 focus-visible:outline-brand-blue-primary';
const textButton =
  'flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold text-brand-blue-primary transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-blue-primary';

const addButton =
  'touch-target-expand mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-brand-blue-primary shadow-sm transition-colors hover:border-brand-blue-primary hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-blue-primary';
const fieldCore =
  'rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-900 placeholder:text-slate-400 focus:border-brand-blue-primary focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/30';
const fieldBase = `w-full ${fieldCore}`;
// field-sizing keeps text boxes fitted as columns are added or resized.
const growField = `${fieldBase} resize-none [field-sizing:content]`;

const clone = (r: Rubric): Rubric => JSON.parse(JSON.stringify(r)) as Rubric;

const newLevel = (points: number, label = ''): RubricLevel => ({
  id: crypto.randomUUID(),
  label,
  points,
});

const nextPoints = (levels: RubricLevel[]) =>
  levels.reduce((m, l) => Math.max(m, l.points), -1) + 1;

// A cleared field stays blank while typing and shows the kept points on blur, never saving 0.
const LevelPointsInput: React.FC<
  Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'onBlur'
  > &
    TourAnchorAttrs & { points: number; onPoints: (points: number) => void }
> = ({ points, onPoints, ...rest }) => {
  const [text, setText] = useState<string | null>(null);
  return (
    // no-tour-anchor: the caller passes the points field's anchor in rest
    <input
      {...rest}
      type="number"
      min={0}
      step="any"
      value={text ?? points}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const n = Number(raw);
        if (raw.trim() !== '' && Number.isFinite(n) && n >= 0) onPoints(n);
      }}
      onBlur={() => setText(null)}
    />
  );
};

const tableGuideAnchor: GuideFieldAnchor = (field, key) => {
  switch (field) {
    case 'guidelines':
      return tourFieldAttr(
        'quiz-grading.rubric-table-guide-guidelines',
        'quiz',
        key
      );
    case 'example':
      return tourFieldAttr(
        'quiz-grading.rubric-table-guide-example',
        'quiz',
        key
      );
    case 'example-add':
      return tourFieldAttr(
        'quiz-grading.rubric-table-guide-example-add',
        'quiz',
        key
      );
    case 'example-remove':
      return tourFieldAttr(
        'quiz-grading.rubric-table-guide-example-remove',
        'quiz',
        key
      );
    case 'points':
      return tourFieldAttr(
        'quiz-grading.rubric-table-guide-points',
        'quiz',
        key
      );
  }
};

const fieldSizing =
  typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');

const autoGrow = (el: HTMLTextAreaElement | null) => {
  if (!el || fieldSizing) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
};

export const RubricTableModal: React.FC<RubricTableModalProps> = ({
  rubric,
  order,
  onOrderChange,
  scores,
  onClose,
  onSave,
  initialEditing = false,
  editStructure = false,
  editLevels = false,
  saveLabel = 'Save',
  forStudent = false,
  asPage,
  controlled,
}) => {
  const [ownDraft, setOwnDraft] = useState<Rubric | null>(() =>
    initialEditing ? clone(rubric) : null
  );
  const draft = controlled ? controlled.draft : ownDraft;
  const setDraft = (
    update: Rubric | null | ((d: Rubric | null) => Rubric | null)
  ) => {
    if (!controlled) return setOwnDraft(update);
    controlled.setDraft(
      (prev) => (typeof update === 'function' ? update(prev) : update) ?? prev
    );
  };
  // Fixed when editing starts, so typing a label or adding a level doesn't switch layouts.
  const [editShared, setEditShared] = useState(
    () =>
      sharedLabels(
        rubric.criteria.map((c) => orderRubricLevels(c.levels, order))
      ) !== null
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const titleFieldRef = useRef<HTMLDivElement>(null);
  // A rubric loaded in place keeps the window (and full screen) but starts its editing state fresh.
  const loadKey = controlled?.loadKey ?? 0;
  const [seenLoadKey, setSeenLoadKey] = useState(loadKey);
  if (loadKey !== seenLoadKey) {
    setSeenLoadKey(loadKey);
    setRenaming(false);
    setError(null);
    setPrintError(null);
    if (controlled)
      setEditShared(
        sharedLabels(
          controlled.draft.criteria.map((c) =>
            orderRubricLevels(c.levels, order)
          )
        ) !== null
      );
  }
  const auth = useContext(AuthContext);
  const isMobile = useIsMobile();
  const canPrint = !forStudent;
  // Import, Share and Settings sit in one row above the table; Print and the order move into Settings.
  const actionRow =
    !!controlled &&
    (!!controlled.onImport ||
      !!controlled.share?.length ||
      !!controlled.settings?.length);
  const canSetTotal = !!auth?.canAccessFeature('rubric-score-scaling');
  const editing = draft !== null;
  const shown = draft ?? rubric;
  const guideEditing = editing && isScoringGuide(shown);
  const scaleEditing =
    editing &&
    canSetTotal &&
    (isScoringGuide(shown) || !!auth?.canAccessFeature('levels-rubric-scale'));
  // Converting rebuilds every row's levels, so shared columns are re-checked.
  const switchTemplate = useRubricTemplateSwitch(draft, (next) => {
    setDraft(next);
    setEditShared(
      sharedLabels(
        next.criteria.map((c) => orderRubricLevels(c.levels, order))
      ) !== null
    );
  });

  const rows = shown.criteria.map((c) => orderRubricLevels(c.levels, order));
  const columns = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const headers = editing
    ? editShared
      ? (rows[0]?.map((l) => l.label) ?? null)
      : null
    : sharedLabels(rows);
  const scored = rubric.criteria.filter((c) => scores.has(c.id));
  const earned = scored.reduce(
    (sum, c) => sum + (scores.get(c.id)?.points ?? 0),
    0
  );
  const dupes = editing ? duplicatePointCriteria(shown) : new Set<string>();

  const patchCriterion = (id: string, patch: Partial<RubricCriterion>) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            criteria: d.criteria.map((c) =>
              c.id === id ? { ...c, ...patch } : c
            ),
          }
        : d
    );
  const patchLevel = (
    criterionId: string,
    levelId: string,
    patch: Partial<RubricLevel>
  ) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            criteria: d.criteria.map((c) =>
              c.id === criterionId
                ? {
                    ...c,
                    levels: c.levels.map((l) =>
                      l.id === levelId ? { ...l, ...patch } : l
                    ),
                  }
                : c
            ),
          }
        : d
    );
  // A shared column header renames that level in every criterion.
  const renameColumn = (index: number, label: string) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            criteria: d.criteria.map((c) => {
              const target = orderRubricLevels(c.levels, order)[index];
              return target
                ? {
                    ...c,
                    levels: c.levels.map((l) =>
                      l.id === target.id ? { ...l, label } : l
                    ),
                  }
                : c;
            }),
          }
        : d
    );

  const draftHeaders = headers;
  const structure = editing && editStructure;
  const levelEdits = editing && (editStructure || editLevels);
  // The add-level control sits after the last level, in a trailing column when a row is full.
  const addColumn = levelEdits && columns < RUBRIC_MAX_LEVELS;

  const startEditing = () => {
    setError(null);
    setEditShared(sharedLabels(rows) !== null);
    setDraft(clone(rubric));
  };
  const stopEditing = () => {
    setError(null);
    if (initialEditing) onClose();
    else setDraft(null);
  };

  const addCriterion = () =>
    setDraft((d) => {
      if (!d) return d;
      if (isScoringGuide(d))
        return { ...d, criteria: [...d.criteria, newGuideRow()] };
      const template = d.criteria[0]?.levels ?? [newLevel(0), newLevel(1)];
      return {
        ...d,
        criteria: [
          ...d.criteria,
          {
            id: crypto.randomUUID(),
            name: '',
            levels: template.map((l) =>
              newLevel(l.points, editShared ? l.label : '')
            ),
          },
        ],
      };
    });
  const removeCriterion = (id: string) =>
    setDraft((d) =>
      d ? { ...d, criteria: d.criteria.filter((c) => c.id !== id) } : d
    );
  // With shared columns a level is added to or removed from every criterion.
  const addLevel = (criterionId?: string) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            criteria: d.criteria.map((c) =>
              (criterionId === undefined || c.id === criterionId) &&
              c.levels.length < RUBRIC_MAX_LEVELS
                ? {
                    ...c,
                    levels: [...c.levels, newLevel(nextPoints(c.levels))],
                  }
                : c
            ),
          }
        : d
    );
  const removeLevel = (index: number, criterionId?: string) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            criteria: d.criteria.map((c) => {
              if (criterionId !== undefined && c.id !== criterionId) return c;
              const target = orderRubricLevels(c.levels, order)[index];
              return target && c.levels.length > RUBRIC_MIN_LEVELS
                ? { ...c, levels: c.levels.filter((l) => l.id !== target.id) }
                : c;
            }),
          }
        : d
    );

  const save = async () => {
    if (!draft || !onSave) return;
    const scaleError = scaleErrors(draft)[0];
    if (scaleError) {
      setError(scaleError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // The builder validates blanks itself; the grader fills them so a saved rubric stays readable.
      const fill = !editStructure;
      const clean: Rubric = {
        ...withFittedScale(draft),
        title: draft.title.trim() || (fill ? rubric.title : ''),
        updatedAt: Date.now(),
        criteria: draft.criteria.map((c) => ({
          ...c,
          name: c.name.trim() || (fill ? 'Untitled category' : ''),
          ...(c.description?.trim()
            ? { description: c.description.trim() }
            : { description: undefined }),
          levels: c.levels.map((l) => ({
            ...l,
            label: l.label.trim() || (fill ? 'Untitled level' : ''),
            ...(l.description?.trim()
              ? { description: l.description.trim() }
              : { description: undefined }),
          })),
        })),
      };
      await onSave(clone(clean));
      if (initialEditing) onClose();
      else setDraft(null);
    } catch (err) {
      if (err instanceof RubricSaveCancelled) return;
      setError(
        err instanceof Error ? err.message : 'The rubric could not be saved.'
      );
    } finally {
      setSaving(false);
    }
  };

  // Per-row add for criteria with their own level names; shared columns add from the header.
  const rowAdd = (ri: number, criterionId: string) =>
    levelEdits &&
    !editShared &&
    (shown.criteria.find((c) => c.id === criterionId)?.levels.length ?? 0) <
      RUBRIC_MAX_LEVELS && (
      <button
        type="button"
        onClick={() => addLevel(criterionId)}
        aria-label={`Add level to category ${ri + 1}`}
        title="Add level"
        {...tourFieldAttr(
          'quiz-grading.rubric-table-add-level',
          'quiz',
          String(ri + 1)
        )}
        className={addButton}
      >
        <Plus className="h-5 w-5" aria-hidden />
      </button>
    );

  const runPrint = () => {
    setPrintError(null);
    try {
      printRubric(shown, order);
    } catch (err) {
      setPrintError(
        err instanceof Error ? err.message : 'The rubric could not print.'
      );
    }
  };
  const orderLabel = order === 'high-first' ? 'Highest first' : 'Lowest first';
  const printItem: OverflowMenuItem = {
    id: 'print',
    label: 'Print',
    icon: Printer,
    onClick: runPrint,
    anchor: tourTypeAttr('quiz-grading.rubric-table-print', 'quiz'),
  };
  const orderItem: OverflowMenuItem = {
    id: 'order',
    label: 'Highest first',
    icon: ArrowLeftRight,
    checked: order === 'high-first',
    keepOpen: true,
    onClick: onOrderChange,
    anchor: tourTypeAttr('quiz-grading.rubric-table-order', 'quiz'),
  };
  const settingsItems: OverflowMenuItem[] = [
    ...(canPrint ? [printItem] : []),
    ...(controlled?.settings ?? []),
    ...(guideEditing ? [] : [orderItem]),
  ];
  const shareItems = controlled?.share ?? [];
  const importItem: OverflowMenuItem | null = controlled?.onImport
    ? {
        id: 'import',
        label: 'Import',
        icon: Upload,
        onClick: controlled.onImport,
        anchor: tourTypeAttr('quiz-rubric.builder-import', 'quiz'),
      }
    : null;
  const menuTrigger = (Icon: typeof Share2, label: string) => (
    <span className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-slate-700">
      <Icon className="h-4 w-4" aria-hidden />
      {label}
      <ChevronDown className="h-3.5 w-3.5 text-slate-500" aria-hidden />
    </span>
  );
  const menuTriggerClass =
    'rounded-lg border border-slate-200 bg-white shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-50';
  // Phones get one Settings menu; Share opens as a side menu in it.
  const narrowItems: OverflowMenuItem[] = [
    ...(importItem ? [importItem] : []),
    ...(shareItems.length
      ? [
          {
            id: 'share',
            label: 'Share',
            icon: Share2,
            onClick: () => undefined,
            submenu: shareItems,
            anchor: tourTypeAttr('quiz-rubric.builder-share', 'quiz'),
          },
        ]
      : []),
    ...settingsItems,
  ];
  const descriptionField = editing ? (
    <textarea
      ref={autoGrow}
      rows={1}
      value={shown.description ?? ''}
      onChange={(e) => {
        const v = e.target.value;
        setDraft((d) => (d ? { ...d, description: v } : d));
        autoGrow(e.target);
      }}
      placeholder="Rubric description"
      aria-label="Rubric description"
      {...tourFieldAttr(
        'quiz-grading.rubric-table-field',
        'quiz',
        'description'
      )}
      className={`${growField} text-sm ${actionRow ? 'min-w-0 flex-[1_1_16rem] py-2' : 'mb-4'}`}
    />
  ) : (
    rubric.description && (
      <p
        className={`text-sm leading-relaxed text-slate-600 ${actionRow ? 'min-w-0 flex-[1_1_16rem]' : 'mb-4'}`}
      >
        {rubric.description}
      </p>
    )
  );
  // The description shares the row with Import, Share and Settings to save height.
  const actions = actionRow ? (
    <div className="mb-3 flex flex-wrap items-start justify-end gap-2">
      {descriptionField}
      {isMobile ? (
        <OverflowMenu
          items={narrowItems}
          ariaLabel="Rubric actions"
          triggerTitle="Rubric actions"
          triggerIcon={Settings}
          triggerClassName={`${menuTriggerClass} relative touch-target-expand p-2 text-slate-700`}
          triggerAnchor={tourTypeAttr('quiz-rubric.builder-actions', 'quiz')}
          destructiveLast={false}
        />
      ) : (
        <>
          {importItem && (
            <Button
              type="button"
              variant="outline"
              textCase="sentence"
              onClick={importItem.onClick}
              {...importItem.anchor}
              icon={<Upload className="h-4 w-4" aria-hidden />}
            >
              Import
            </Button>
          )}
          {shareItems.length > 0 && (
            <OverflowMenu
              items={shareItems}
              ariaLabel="Share"
              triggerContent={menuTrigger(Share2, 'Share')}
              triggerClassName={menuTriggerClass}
              triggerAnchor={tourTypeAttr('quiz-rubric.builder-share', 'quiz')}
              destructiveLast={false}
            />
          )}
          {settingsItems.length > 0 && (
            <OverflowMenu
              items={settingsItems}
              ariaLabel="Settings"
              triggerContent={menuTrigger(Settings, 'Settings')}
              triggerClassName={menuTriggerClass}
              triggerAnchor={tourTypeAttr(
                'quiz-rubric.builder-settings',
                'quiz'
              )}
              destructiveLast={false}
            />
          )}
        </>
      )}
    </div>
  ) : null;

  const headerButton =
    'flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white';

  const picker = editing ? controlled?.picker : undefined;
  // With a picker the title field is the rubric menu; typing happens after Rename or on a blank title.
  const titleTyping = !!picker && (renaming || !shown.title.trim());
  const pickerAnchors = {
    triggerAnchor: tourTypeAttr('quiz-rubric.builder-library', 'quiz'),
    itemAnchor: (path: string) =>
      tourFieldAttr('quiz-rubric.builder-library-row', 'quiz', path),
  };
  // One bar: back, title, type, Print, order, then points on the right.
  const header = (
    <div
      className={`mb-4 flex shrink-0 items-start gap-2 bg-brand-blue-primary px-4 py-2.5 text-white sm:gap-3 sm:px-6 ${fullscreen || asPage ? '' : 'rounded-t-2xl'}`}
    >
      {asPage && (
        <button
          type="button"
          onClick={onClose}
          {...tourTypeAttr('quiz-grading.rubric-table-back', 'quiz')}
          aria-label={asPage.backLabel}
          title={asPage.backLabel}
          className="relative touch-target-expand -ml-1.5 mt-0.5 shrink-0 rounded-lg p-1.5 text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
      )}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <div
          className={`flex min-w-0 items-center gap-2 ${editing ? 'max-w-xl flex-[1_1_14rem]' : 'flex-[0_1_auto]'}`}
        >
          {picker ? (
            <div
              ref={titleFieldRef}
              className="flex min-w-0 flex-1 items-center rounded-md border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-white/70"
            >
              {titleTyping ? (
                <>
                  <input
                    autoFocus={renaming}
                    onFocus={() => setRenaming(true)}
                    onBlur={() => setRenaming(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                    value={shown.title}
                    onChange={(e) =>
                      setDraft((d) => (d ? { ...d, title: e.target.value } : d))
                    }
                    placeholder="Rubric title"
                    aria-label="Rubric title"
                    {...tourFieldAttr(
                      'quiz-grading.rubric-table-field',
                      'quiz',
                      'title'
                    )}
                    className="min-w-0 flex-1 rounded-l-md bg-transparent px-2 py-1.5 text-base font-bold text-slate-900 placeholder:text-slate-400 focus:outline-hidden"
                  />
                  <OverflowMenu
                    items={picker}
                    ariaLabel="Select a rubric"
                    triggerTitle="Select a rubric"
                    triggerIcon={ChevronDown}
                    triggerClassName="relative touch-target-expand mr-0.5 rounded-md text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
                    fieldRef={titleFieldRef}
                    placement="bottom-start"
                    destructiveLast={false}
                    {...pickerAnchors}
                  />
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-click-outside-ignore="true"
                    onClick={() => setPickerOpen((o) => !o)}
                    aria-hidden
                    tabIndex={-1}
                    className="min-w-0 truncate py-1.5 pl-2 text-left text-base font-bold text-slate-900"
                  >
                    {shown.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenaming(true)}
                    aria-label="Rename rubric"
                    title="Rename rubric"
                    {...tourTypeAttr('quiz-rubric.builder-rename', 'quiz')}
                    className="relative touch-target-expand ml-1 shrink-0 rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    data-click-outside-ignore="true"
                    onClick={() => setPickerOpen((o) => !o)}
                    aria-hidden
                    tabIndex={-1}
                    className="flex-1 self-stretch"
                  />
                  <OverflowMenu
                    items={picker}
                    ariaLabel="Select a rubric"
                    triggerTitle="Select a rubric"
                    triggerIcon={ChevronDown}
                    triggerClassName="relative touch-target-expand mr-0.5 rounded-md text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
                    open={pickerOpen}
                    onOpenChange={setPickerOpen}
                    fieldRef={titleFieldRef}
                    placement="bottom-start"
                    destructiveLast={false}
                    {...pickerAnchors}
                  />
                </>
              )}
            </div>
          ) : editing ? (
            <input
              value={shown.title}
              onChange={(e) =>
                setDraft((d) => (d ? { ...d, title: e.target.value } : d))
              }
              placeholder="Rubric title"
              aria-label="Rubric title"
              {...tourFieldAttr(
                'quiz-grading.rubric-table-field',
                'quiz',
                'title'
              )}
              className={`${fieldBase} py-1.5 text-base font-bold focus:ring-white/70`}
            />
          ) : (
            <h3 className="min-w-0 break-words text-lg font-bold text-white">
              {shown.title}
            </h3>
          )}
          {onSave && !editing && !initialEditing && (
            <button
              type="button"
              onClick={startEditing}
              {...tourTypeAttr('quiz-grading.rubric-table-edit', 'quiz')}
              className={headerButton}
            >
              <Pencil className="h-4 w-4" aria-hidden />
              Edit
            </button>
          )}
        </div>
        {(levelEdits || (!actionRow && (canPrint || !guideEditing))) && (
          <div className="flex max-w-full shrink-0 flex-wrap items-center gap-x-1 gap-y-2">
            {levelEdits && (
              <div className="mr-2">
                <RubricTemplateSwitch
                  guide={isScoringGuide(shown)}
                  onSwitch={(toGuide) => void switchTemplate(toGuide)}
                  anchor={tourTypeAttr(
                    'quiz-grading.rubric-table-template',
                    'quiz'
                  )}
                />
              </div>
            )}
            {canPrint && !actionRow && (
              <button
                type="button"
                onClick={runPrint}
                aria-label="Print"
                title="Print"
                {...tourTypeAttr('quiz-grading.rubric-table-print', 'quiz')}
                className={headerButton}
              >
                <Printer className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">Print</span>
              </button>
            )}
            {!guideEditing && !actionRow && (
              <button
                type="button"
                onClick={onOrderChange}
                {...tourTypeAttr('quiz-grading.rubric-table-order', 'quiz')}
                title={orderLabel}
                aria-label={`Level order: ${order === 'high-first' ? 'Highest' : 'Lowest'} first. Switch to ${order === 'high-first' ? 'lowest' : 'highest'} first`}
                className={headerButton}
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">{orderLabel}</span>
              </button>
            )}
          </div>
        )}
        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-sm text-white">
          {scored.length > 0 && !editing ? (
            <span className="font-semibold">
              {forStudent ? 'Rubric score' : 'This student'} {earned} /{' '}
              {rubricMaxPoints(rubric)}
              {rubricConverts(rubric) &&
                ` · Score ${formatScore(rubricScoreToScore(rubric, earned))} / ${rubricTotalPoints(rubric)}`}
            </span>
          ) : editing && canSetTotal ? (
            <>
              <label htmlFor="rubric-total-points" className="font-semibold">
                Total points
              </label>
              <input
                id="rubric-total-points"
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={shown.totalPoints ?? ''}
                placeholder={String(rubricMaxPoints(shown))}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  setDraft((d) => {
                    if (!d) return d;
                    const { totalPoints: _total, ...rest } = d;
                    return e.target.value.trim() !== '' && n >= 1
                      ? { ...rest, totalPoints: n }
                      : rest;
                  });
                }}
                {...tourFieldAttr(
                  'quiz-grading.rubric-table-field',
                  'quiz',
                  'total-points'
                )}
                className={`${fieldCore} w-20 py-1.5 focus:ring-white/70`}
              />
              {shown.totalPoints !== undefined && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => {
                      if (!d) return d;
                      const { totalPoints: _total, ...rest } = d;
                      return rest;
                    })
                  }
                  {...tourFieldAttr(
                    'quiz-grading.rubric-table-field',
                    'quiz',
                    'use-rubric-total'
                  )}
                  className="rounded-md px-2 py-1 font-semibold text-white underline transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
                >
                  {`Use rubric total (${rubricMaxPoints(shown)})`}
                </button>
              )}
            </>
          ) : (
            <span>
              <span className="font-semibold">Total points</span>{' '}
              {rubricTotalPoints(shown)}
            </span>
          )}
        </div>
      </div>
      {!asPage && (
        <div className="flex shrink-0 items-center gap-1">
          <FullscreenToggleButton
            fullscreen={fullscreen}
            onToggle={() => setFullscreen(!fullscreen)}
            onAccent
          />
          <IconButton
            icon={<X size={20} />}
            label="Close"
            variant="on-dark"
            size="xs"
            onClick={onClose}
            {...tourTypeAttr('quiz-grading.rubric-table-x', 'quiz')}
          />
        </div>
      )}
    </div>
  );

  const footer = controlled ? (
    controlled.footer
  ) : (
    <div className="flex flex-col items-center gap-2">
      {error && (
        <p className="text-sm font-semibold text-brand-red-dark">{error}</p>
      )}
      {editing ? (
        <div className="flex justify-center gap-3">
          <Button
            type="button"
            onClick={stopEditing}
            disabled={saving}
            {...tourTypeAttr('quiz-grading.rubric-table-cancel', 'quiz')}
            variant="outline"
            textCase="sentence"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void save()}
            disabled={saving || dupes.size > 0}
            {...tourTypeAttr('quiz-grading.rubric-table-save', 'quiz')}
            textCase="sentence"
          >
            {saving ? 'Saving…' : saveLabel}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          onClick={onClose}
          {...tourTypeAttr('quiz-grading.rubric-table-close', 'quiz')}
          textCase="sentence"
        >
          Close
        </Button>
      )}
    </div>
  );

  const bodyContent = (
    <>
      {printError && (
        <p className="mb-3 text-sm font-semibold text-brand-red-dark">
          {printError}
        </p>
      )}
      {actions}
      {controlled?.toolbar}
      {!actionRow && descriptionField}
      {guideEditing ? (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
          {shown.criteria.map((criterion, ri) => (
            <div
              key={criterion.id}
              className="grid gap-4 px-4 py-4 sm:grid-cols-[15rem_1fr]"
            >
              <span className="flex items-start gap-1">
                <textarea
                  ref={autoGrow}
                  rows={1}
                  placeholder="Part name"
                  value={criterion.name}
                  onChange={(e) => {
                    patchCriterion(criterion.id, { name: e.target.value });
                    autoGrow(e.target);
                  }}
                  aria-label={`Category ${ri + 1} name`}
                  {...tourFieldAttr(
                    'quiz-grading.rubric-table-field',
                    'quiz',
                    `${ri + 1}-name`
                  )}
                  className={`${growField} min-w-0 flex-1 text-sm font-bold`}
                />
                {structure && shown.criteria.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeCriterion(criterion.id)}
                    aria-label={`Remove category ${ri + 1}`}
                    {...tourFieldAttr(
                      'quiz-grading.rubric-table-remove-criterion',
                      'quiz',
                      String(ri + 1)
                    )}
                    className={removeButton}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </span>
              <GuideRowFields
                criterion={criterion}
                index={ri}
                onPatch={(patch) => patchCriterion(criterion.id, patch)}
                anchor={tableGuideAnchor}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table
            className="w-full min-w-[44rem] table-fixed border-collapse text-left"
            style={
              editing
                ? {
                    minWidth: `${15 + columns * 12 + (addColumn ? 3.5 : 0)}rem`,
                  }
                : undefined
            }
          >
            <colgroup>
              <col className="w-60" />
              {Array.from({ length: columns }, (_, i) => (
                <col key={i} />
              ))}
              {addColumn && <col className="w-14" />}
            </colgroup>
            {draftHeaders && (
              <thead>
                <tr className="bg-slate-50">
                  <th
                    scope="col"
                    className="sticky left-0 bg-slate-50 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-500"
                  >
                    Category
                  </th>
                  {draftHeaders.map((label, i) => (
                    <th
                      key={i}
                      scope="col"
                      className="border-l border-slate-200 px-4 py-3 text-sm font-bold text-slate-800"
                    >
                      {editing ? (
                        <span className="flex items-start gap-1">
                          <textarea
                            ref={autoGrow}
                            rows={1}
                            value={label}
                            onChange={(e) => {
                              renameColumn(i, e.target.value);
                              autoGrow(e.target);
                            }}
                            placeholder="Level name"
                            aria-label={`Level ${i + 1} name`}
                            {...tourFieldAttr(
                              'quiz-grading.rubric-table-field',
                              'quiz',
                              `column-${i + 1}`
                            )}
                            className={`${growField} min-w-0 flex-1 text-sm font-bold`}
                          />
                          {levelEdits && columns > RUBRIC_MIN_LEVELS && (
                            <button
                              type="button"
                              onClick={() => removeLevel(i)}
                              aria-label={`Remove level ${i + 1}`}
                              {...tourFieldAttr(
                                'quiz-grading.rubric-table-remove-level',
                                'quiz',
                                String(i + 1)
                              )}
                              className={removeButton}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
                            </button>
                          )}
                        </span>
                      ) : (
                        label
                      )}
                    </th>
                  ))}
                  {addColumn && (
                    <th
                      scope="col"
                      className="border-l border-slate-200 px-1 py-3"
                    >
                      {editShared && (
                        <button
                          type="button"
                          onClick={() => addLevel()}
                          aria-label="Add level"
                          title="Add level"
                          {...tourFieldAttr(
                            'quiz-grading.rubric-table-add-level',
                            'quiz',
                            'all'
                          )}
                          className={addButton}
                        >
                          <Plus className="h-5 w-5" aria-hidden />
                        </button>
                      )}
                    </th>
                  )}
                </tr>
              </thead>
            )}
            <tbody>
              {shown.criteria.map((criterion, ri) => {
                const picked = editing ? undefined : scores.get(criterion.id);
                const levels = rows[ri];
                const max = criterionMaxPoints(criterion);
                const hasDupes = dupes.has(criterion.id);
                return (
                  <tr
                    key={criterion.id}
                    className={`align-top ${draftHeaders || ri > 0 ? 'border-t border-slate-200' : ''}`}
                  >
                    <th
                      scope="row"
                      className="sticky left-0 bg-slate-50 px-4 py-4 font-normal"
                    >
                      {editing ? (
                        <>
                          <span className="flex items-start gap-1">
                            <textarea
                              ref={autoGrow}
                              rows={1}
                              placeholder="Category name"
                              value={criterion.name}
                              onChange={(e) => {
                                patchCriterion(criterion.id, {
                                  name: e.target.value,
                                });
                                autoGrow(e.target);
                              }}
                              aria-label={`Category ${ri + 1} name`}
                              {...tourFieldAttr(
                                'quiz-grading.rubric-table-field',
                                'quiz',
                                `${ri + 1}-name`
                              )}
                              className={`${growField} min-w-0 flex-1 text-sm font-bold`}
                            />
                            {structure && shown.criteria.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeCriterion(criterion.id)}
                                aria-label={`Remove category ${ri + 1}`}
                                {...tourFieldAttr(
                                  'quiz-grading.rubric-table-remove-criterion',
                                  'quiz',
                                  String(ri + 1)
                                )}
                                className={removeButton}
                              >
                                <Trash2 className="h-4 w-4" aria-hidden />
                              </button>
                            )}
                          </span>
                          <textarea
                            ref={autoGrow}
                            rows={2}
                            value={criterion.description ?? ''}
                            onChange={(e) => {
                              patchCriterion(criterion.id, {
                                description: e.target.value,
                              });
                              autoGrow(e.target);
                            }}
                            placeholder="Description"
                            aria-label={`Category ${ri + 1} description`}
                            {...tourFieldAttr(
                              'quiz-grading.rubric-table-field',
                              'quiz',
                              `${ri + 1}-description`
                            )}
                            className={`${growField} mt-2 min-h-14 text-xs leading-relaxed`}
                          />
                        </>
                      ) : (
                        <>
                          <span className="block break-words text-sm font-bold leading-snug text-slate-900">
                            {criterion.name}
                          </span>
                          {criterion.description && (
                            <span className="mt-1.5 block whitespace-pre-line text-xs leading-relaxed text-slate-500">
                              {criterion.description}
                            </span>
                          )}
                          {criterion.guide && (
                            <RubricGuideExamples
                              examples={criterion.guide.examples ?? []}
                            />
                          )}
                        </>
                      )}
                      <span
                        className={`mt-3 block text-xs font-semibold tabular-nums ${
                          hasDupes
                            ? 'text-brand-red-dark'
                            : picked
                              ? 'text-brand-blue-primary'
                              : 'text-slate-500'
                        }`}
                      >
                        {hasDupes
                          ? 'Each level needs different points'
                          : picked
                            ? `${picked.points} of ${pts(max)}`
                            : pts(max)}
                      </span>
                    </th>
                    {Array.from({ length: columns }, (_, i) => {
                      const level = levels[i];
                      if (!level)
                        return (
                          <td
                            key={i}
                            className="border-l border-slate-200 bg-slate-50/50 px-3 py-3 align-middle"
                          >
                            {i === levels.length && rowAdd(ri, criterion.id)}
                          </td>
                        );
                      const cellRemove = levelEdits &&
                        !editShared &&
                        levels.length > RUBRIC_MIN_LEVELS && (
                          // eslint-disable-next-line no-restricted-syntax -- a remove button per rubric level cell, not a number picker
                          <button
                            type="button"
                            onClick={() => removeLevel(i, criterion.id)}
                            aria-label={`Remove category ${ri + 1} level ${i + 1}`}
                            {...tourFieldAttr(
                              'quiz-grading.rubric-table-remove-level',
                              'quiz',
                              `${ri + 1}-${i + 1}`
                            )}
                            className={removeButton}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden />
                          </button>
                        );
                      const isPicked = picked?.levelId === level.id;
                      if (editing) {
                        return (
                          <td
                            key={level.id}
                            className="border-l border-slate-200 bg-white px-3 py-3"
                          >
                            {!draftHeaders && (
                              <span className="mb-2 flex items-start gap-1">
                                <textarea
                                  ref={autoGrow}
                                  rows={1}
                                  value={level.label}
                                  onChange={(e) => {
                                    patchLevel(criterion.id, level.id, {
                                      label: e.target.value,
                                    });
                                    autoGrow(e.target);
                                  }}
                                  aria-label={`Category ${ri + 1} level ${i + 1} name`}
                                  {...tourFieldAttr(
                                    'quiz-grading.rubric-table-field',
                                    'quiz',
                                    `${ri + 1}-${i + 1}-label`
                                  )}
                                  placeholder="Level name"
                                  className={`${growField} min-w-0 flex-1 text-sm font-bold`}
                                />
                                {cellRemove}
                              </span>
                            )}
                            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                              <LevelPointsInput
                                points={level.points}
                                onPoints={(n) =>
                                  patchLevel(criterion.id, level.id, {
                                    points: n,
                                  })
                                }
                                aria-label={`Category ${ri + 1} level ${i + 1} points`}
                                aria-invalid={hasDupes || undefined}
                                {...tourFieldAttr(
                                  'quiz-grading.rubric-table-field',
                                  'quiz',
                                  `${ri + 1}-${i + 1}-points`
                                )}
                                className={`${fieldCore} w-16 text-right text-sm font-bold tabular-nums aria-[invalid]:border-brand-red-primary`}
                              />
                              pts
                            </label>
                            <textarea
                              ref={autoGrow}
                              rows={3}
                              value={level.description ?? ''}
                              onChange={(e) => {
                                patchLevel(criterion.id, level.id, {
                                  description: e.target.value,
                                });
                                autoGrow(e.target);
                              }}
                              placeholder="Description"
                              aria-label={`Category ${ri + 1} level ${i + 1} description`}
                              {...tourFieldAttr(
                                'quiz-grading.rubric-table-field',
                                'quiz',
                                `${ri + 1}-${i + 1}-description`
                              )}
                              className={`${growField} mt-2 min-h-16 text-[13px] leading-relaxed`}
                            />
                          </td>
                        );
                      }
                      return (
                        <td
                          key={level.id}
                          aria-current={isPicked || undefined}
                          className={`border-l px-4 py-4 ${
                            isPicked
                              ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                              : 'border-slate-200 bg-white text-slate-900'
                          }`}
                        >
                          <span className="flex items-center justify-between gap-2">
                            {draftHeaders ? (
                              <span
                                className={`text-sm font-bold tabular-nums ${isPicked ? 'text-white' : 'text-slate-700'}`}
                              >
                                {pts(level.points)}
                              </span>
                            ) : (
                              <span className="break-words text-sm font-bold">
                                {level.label}
                              </span>
                            )}
                            {isPicked ? (
                              <Check
                                className="h-4 w-4 shrink-0"
                                aria-label="Selected"
                              />
                            ) : (
                              !draftHeaders && (
                                <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-500">
                                  {pts(level.points)}
                                </span>
                              )
                            )}
                          </span>
                          {level.description && (
                            <span
                              className={`mt-2 block whitespace-pre-line text-[13px] leading-relaxed ${
                                isPicked ? 'text-white' : 'text-slate-600'
                              }`}
                            >
                              {level.description}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    {addColumn && (
                      <td className="border-l border-slate-200 bg-slate-50/50 px-1 py-3 align-middle">
                        {levels.length === columns && rowAdd(ri, criterion.id)}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {structure && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={addCriterion}
            {...tourTypeAttr('quiz-grading.rubric-table-add-criterion', 'quiz')}
            className={textButton}
          >
            <Plus className="h-4 w-4" aria-hidden />
            {guideEditing ? 'Add part' : 'Add category'}
          </button>
          {scaleEditing && !shown.scale && (
            <button
              type="button"
              onClick={() =>
                setDraft((d) =>
                  d ? { ...d, scale: plainScale(rubricMaxPoints(d)) } : d
                )
              }
              {...tourFieldAttr(
                'quiz-grading.rubric-table-field',
                'quiz',
                'add-scale'
              )}
              className={textButton}
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add scale
            </button>
          )}
        </div>
      )}
      {shown.scale && (
        <div className="mt-4">
          <RubricScaleTable
            rubric={shown}
            edit={
              scaleEditing
                ? {
                    onPercent: (n, percent) =>
                      setDraft((d) => {
                        const rows = d && scaleRows(d);
                        if (!d || !rows) return d;
                        return {
                          ...d,
                          scale: rows.map((p, i) => (i === n ? percent : p)),
                        };
                      }),
                    reviewFrom: shown.scale.length,
                    fieldProps: (n) =>
                      tourFieldAttr(
                        'quiz-grading.rubric-table-field',
                        'quiz',
                        `scale-${n}`
                      ),
                  }
                : undefined
            }
          />
          {scaleEditing && (
            <button
              type="button"
              onClick={() =>
                setDraft((d) => {
                  if (!d) return d;
                  const { scale: _scale, ...rest } = d;
                  return rest;
                })
              }
              {...tourFieldAttr(
                'quiz-grading.rubric-table-field',
                'quiz',
                'remove-scale'
              )}
              className="mt-2 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold text-brand-red-primary transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
            >
              Remove scale
            </button>
          )}
        </div>
      )}
      {controlled?.belowTable}
    </>
  );

  // Keyed so a rubric loaded in place gets fresh fields without rebuilding the window.
  const body = <React.Fragment key={loadKey}>{bodyContent}</React.Fragment>;

  if (asPage) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-white">
        {header}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-10">{body}</div>
        {(editing || controlled) && (
          <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-6 py-4">
            {footer}
          </div>
        )}
      </div>
    );
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      customHeader={header}
      maxWidth="max-w-6xl"
      zIndex="z-modal-deep"
      fullscreen={fullscreen}
      onFullscreenChange={setFullscreen}
      ariaLabel={rubric.title}
      footer={footer}
    >
      {body}
    </Modal>
  );
};

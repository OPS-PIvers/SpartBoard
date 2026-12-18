import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  CommentBankItem,
  CommentBankTag,
  Rubric,
  WrittenAnswerAnnotation,
} from '@/types';
import { RubricStrandChips, RubricStrandPills } from './RubricStrandChips';
import {
  CommentBankInline,
  CommentBankPills,
  SaveToBankButton,
} from './CommentBankControls';
import { useCommentBankContext } from '@/hooks/useCommentBank';
import {
  bankTogglePatch,
  bumpBankUse,
  noteBankQuery,
  noteWithoutQuery,
  toggleBankTag,
  topBankMatch,
} from '@/utils/commentBank';
import { CopyTextButton } from './CopyTextButton';
import { useTranslation } from 'react-i18next';
import { useBankListHidden } from '@/hooks/useBankListHidden';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import {
  toggleStrandTag,
  type RubricStrandTag,
} from '@/utils/rubricStrandTags';
import {
  getPlainTextOffsetFromRange,
  parseSnapshotRoot,
  PREVIEW_ANNOTATION_ID,
  htmlToPlainText,
  renderAnnotatedSnapshot,
} from '@/utils/writtenAnnotations';
import { SectionLabel } from '@/components/common/SectionLabel';
import { AnnotationPopover } from '@/components/common/annotations/AnnotationPopover';
import {
  annotationPopoverStyle,
  type AnnotationAnchorRect,
} from '@/components/common/annotations/annotationPopoverPlacement';
import { PopoverLayer } from '@/components/common/Popover';
import { usePortalRoot } from '@/components/common/portalRoot';

type Color = NonNullable<WrittenAnswerAnnotation['highlightColor']>;

const preventEdit = (e: React.SyntheticEvent) => e.preventDefault();

let annotationSeq = 0;

interface BaseProps {
  snapshot: string;
  annotations: WrittenAnswerAnnotation[];
}

interface EditProps extends BaseProps {
  mode: 'edit';
  authorUid: string;
  onChange: (next: WrittenAnswerAnnotation[]) => void;
  activeId: string | null;
  onActiveIdChange: (id: string | null) => void;
  rubric?: Rubric;
  autoTagSingleStrand?: boolean;
}

interface ReadProps extends BaseProps {
  mode: 'read';
  light?: boolean;
}

type Props = EditProps | ReadProps;

export const AnnotatedResponseView: React.FC<Props> = (props) => {
  if (props.mode === 'read') {
    return <ReadOnlyView {...props} />;
  }
  return <EditView {...props} />;
};

const COMMENT_CHIP_MIN_HEIGHT = 56;
const COMMENT_CHIP_GAP = 8;
const COMMENT_COLUMN_WIDTH_PX = 240;

const ReadOnlyView: React.FC<ReadProps> = ({
  snapshot,
  annotations,
  light = false,
}) => {
  const articleCls = light
    ? 'border-slate-200 bg-white text-slate-800'
    : 'border-slate-700 bg-slate-800/60 text-slate-100';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pulsedId, setPulsedId] = useState<string | null>(null);
  const [pinnedTops, setPinnedTops] = useState<Record<string, number>>({});
  const [isWide, setIsWide] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    if (typeof window.matchMedia !== 'function') return true;
    return window.matchMedia('(min-width: 768px)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsWide(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const parsedRoot = useMemo(() => parseSnapshotRoot(snapshot), [snapshot]);
  const tree = useMemo(
    () => renderAnnotatedSnapshot({ root: parsedRoot, annotations }),
    [parsedRoot, annotations]
  );

  const commented = useMemo(
    () =>
      annotations.filter(
        (a) =>
          Boolean(a.comment?.trim()) ||
          (a.rubricCriteria?.length ?? 0) > 0 ||
          (a.bankComments?.length ?? 0) > 0
      ),
    [annotations]
  );

  const recomputePinnedTops = useCallback(() => {
    if (!isWide) return;
    if (!articleRef.current) return;
    const article = articleRef.current;
    const rows: { id: string; top: number }[] = [];
    for (const a of commented) {
      const mark = article.querySelector(
        `mark[data-annotation-id="${CSS.escape(a.id)}"]`
      );
      if (!mark) {
        console.warn(
          '[AnnotatedResponseView] annotated highlight has no <mark> in DOM',
          a.id
        );
        continue;
      }
      const rects = (mark as HTMLElement).getClientRects();
      const markRect = rects.length > 0 ? rects[0] : null;
      if (!markRect || (markRect.width === 0 && markRect.height === 0)) {
        continue;
      }
      const articleRect = article.getBoundingClientRect();
      rows.push({ id: a.id, top: markRect.top - articleRect.top });
    }
    rows.sort((a, b) => a.top - b.top);
    const next: Record<string, number> = {};
    let cursor = 0;
    for (const r of rows) {
      const top = Math.max(r.top, cursor);
      next[r.id] = top;
      cursor = top + COMMENT_CHIP_MIN_HEIGHT + COMMENT_CHIP_GAP;
    }
    setPinnedTops((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (prevKeys.length === nextKeys.length) {
        let same = true;
        for (const k of nextKeys) {
          if (prev[k] !== next[k]) {
            same = false;
            break;
          }
        }
        if (same) return prev;
      }
      return next;
    });
  }, [commented, isWide]);

  const recomputePinnedTopsRef = useRef(recomputePinnedTops);
  useEffect(() => {
    recomputePinnedTopsRef.current = recomputePinnedTops;
  }, [recomputePinnedTops]);

  useLayoutEffect(() => {
    recomputePinnedTops();
  }, [recomputePinnedTops, tree]);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const article = articleRef.current;
    if (!article) return;
    const ro = new ResizeObserver(() => recomputePinnedTopsRef.current());
    ro.observe(article);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!pulsedId) return;
    const t = window.setTimeout(() => setPulsedId(null), 1200);
    return () => window.clearTimeout(t);
  }, [pulsedId]);

  const handleMarkClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const mark = (e.target as HTMLElement).closest('mark');
      if (!mark) return;
      const id = mark.getAttribute('data-annotation-id');
      if (!id) return;
      const a = annotations.find((x) => x.id === id);
      if (!a) return;
      if (
        !a.comment?.trim() &&
        !(a.rubricCriteria?.length ?? 0) &&
        !(a.bankComments?.length ?? 0)
      )
        return;
      setPulsedId(id);
    },
    [annotations]
  );

  if (!isWide || commented.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <article
          ref={articleRef}
          className={`rich-text-content rounded-xl border p-4 text-sm leading-relaxed max-w-none min-w-0 wrap-break-word [&_mark]:transition-colors ${articleCls}`}
          onMouseOver={(e) => {
            const t = (e.target as HTMLElement).closest('mark');
            if (t) setHoveredId(t.getAttribute('data-annotation-id'));
          }}
          onMouseOut={() => setHoveredId(null)}
          onClick={handleMarkClick}
        >
          {tree}
        </article>
        {commented.length > 0 && (
          <aside className="flex flex-col gap-2">
            <SectionLabel
              as="h4"
              size="micro"
              tracking="wider"
              tone={light ? 'muted' : 'faint'}
              space="none"
            >
              Teacher notes
            </SectionLabel>
            {commented.map((a) => (
              <CommentChip
                key={a.id}
                annotation={a}
                highlighted={hoveredId === a.id || pulsedId === a.id}
                onHover={(on) => setHoveredId(on ? a.id : null)}
                light={light}
              />
            ))}
          </aside>
        )}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="grid grid-cols-[1fr_auto] gap-4"
      style={{ gridTemplateColumns: `1fr ${COMMENT_COLUMN_WIDTH_PX}px` }}
    >
      <article
        ref={articleRef}
        className={`rich-text-content rounded-xl border p-4 text-sm leading-relaxed max-w-none [&_mark]:transition-colors ${articleCls}`}
        onMouseOver={(e) => {
          const t = (e.target as HTMLElement).closest('mark');
          if (t) setHoveredId(t.getAttribute('data-annotation-id'));
        }}
        onMouseOut={() => setHoveredId(null)}
        onClick={handleMarkClick}
      >
        {tree}
      </article>
      <aside
        className="relative"
        style={{ minHeight: '100%' }}
        aria-label="Teacher notes"
      >
        <SectionLabel
          as="h4"
          size="micro"
          tracking="wider"
          tone={light ? 'muted' : 'faint'}
          space="md"
        >
          Teacher notes
        </SectionLabel>
        {commented.map((a) => (
          <CommentChip
            key={a.id}
            annotation={a}
            highlighted={hoveredId === a.id || pulsedId === a.id}
            pinned
            top={pinnedTops[a.id] ?? 0}
            onHover={(on) => setHoveredId(on ? a.id : null)}
            light={light}
          />
        ))}
      </aside>
    </div>
  );
};

const CommentChip: React.FC<{
  annotation: WrittenAnswerAnnotation;
  highlighted: boolean;
  onHover: (on: boolean) => void;
  pinned?: boolean;
  top?: number;
  light?: boolean;
}> = ({ annotation, highlighted, onHover, pinned, top, light = false }) => (
  <div
    className={`rounded-lg border p-2.5 text-xs leading-relaxed transition-colors ${
      highlighted
        ? light
          ? 'border-brand-blue-light/60 bg-brand-blue-lighter text-slate-800 shadow-xs shadow-brand-blue-primary/10'
          : 'border-brand-blue-lighter/60 bg-brand-blue-light/20 text-slate-100 shadow-lg shadow-brand-blue-light/10'
        : light
          ? 'border-slate-200 bg-slate-50 text-slate-600'
          : 'border-slate-700 bg-slate-800/60 text-slate-300'
    } ${pinned ? 'absolute left-0 right-0' : ''}`}
    style={pinned ? { top: `${top ?? 0}px` } : undefined}
    onMouseEnter={() => onHover(true)}
    onMouseLeave={() => onHover(false)}
  >
    <RubricStrandPills
      tags={annotation.rubricCriteria}
      tone={light ? 'light' : 'dark'}
      className="mb-1.5"
    />
    <CommentBankPills
      tags={annotation.bankComments}
      tone={light ? 'light' : 'dark'}
      className="mb-1.5"
    />
    <span
      aria-hidden
      className={`inline-block w-2 h-2 rounded-full mr-1.5 ${
        annotation.highlightColor === 'green'
          ? 'bg-emerald-400'
          : annotation.highlightColor === 'pink'
            ? 'bg-pink-400'
            : annotation.highlightColor === 'blue'
              ? 'bg-sky-400'
              : 'bg-amber-400'
      }`}
    />
    {annotation.comment}
  </div>
);

const EditView: React.FC<EditProps> = ({
  snapshot,
  annotations,
  authorUid,
  onChange,
  activeId,
  onActiveIdChange,
  rubric,
  autoTagSingleStrand = false,
}) => {
  const singleStrandTags =
    autoTagSingleStrand && rubric?.criteria.length === 1
      ? toggleStrandTag(undefined, rubric.criteria[0].id, rubric)
      : undefined;
  const articleRef = useRef<HTMLElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reactId = useId();
  const justOpenedPendingRef = useRef(false);

  const [pendingSelection, setPendingSelection] = useState<{
    from: number;
    to: number;
  } | null>(null);
  const [pendingComment, setPendingComment] = useState('');
  const [openedFromMarkId, setOpenedFromMarkId] = useState<string | null>(null);

  const parsedRoot = useMemo(() => parseSnapshotRoot(snapshot), [snapshot]);
  const plainText = useMemo(() => htmlToPlainText(snapshot), [snapshot]);
  const annotationsForRender = useMemo<WrittenAnswerAnnotation[]>(() => {
    if (!pendingSelection) return annotations;
    return [
      ...annotations,
      {
        id: PREVIEW_ANNOTATION_ID,
        from: pendingSelection.from,
        to: pendingSelection.to,
        authorUid,
        createdAt: 0,
      },
    ];
  }, [annotations, pendingSelection, authorUid]);
  const tree = useMemo(
    () =>
      renderAnnotatedSnapshot({
        root: parsedRoot,
        annotations: annotationsForRender,
      }),
    [parsedRoot, annotationsForRender]
  );

  const bankApi = useCommentBankContext();

  const handleMouseUp = useCallback(() => {
    if (!articleRef.current || !containerRef.current) return;
    const selection = articleRef.current.ownerDocument.getSelection();
    if (!selection || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const offsets = getPlainTextOffsetFromRange(articleRef.current, range);
    if (!offsets) {
      console.warn(
        '[AnnotatedResponseView] selection could not be resolved to a snapshot offset (does it escape the response?)'
      );
      return;
    }
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    onActiveIdChange(null);
    setPendingComment('');
    setPendingSelection({ from: offsets.from, to: offsets.to });
    justOpenedPendingRef.current = true;
    setTimeout(() => {
      justOpenedPendingRef.current = false;
    }, 0);
  }, [onActiveIdChange]);

  const commitPending = useCallback(
    ({
      color,
      criteria,
      bank,
      comment = pendingComment,
    }: {
      color: Color;
      criteria?: RubricStrandTag[];
      bank?: CommentBankTag[];
      comment?: string;
    }) => {
      if (!pendingSelection) return;
      const id = `${reactId}-${Date.now()}-${++annotationSeq}`;
      const next: WrittenAnswerAnnotation = {
        id,
        from: pendingSelection.from,
        to: pendingSelection.to,
        highlightColor: color,
        authorUid,
        createdAt: Date.now(),
        ...(comment.trim() ? { comment: comment.trim() } : {}),
        ...(criteria?.length ? { rubricCriteria: criteria } : {}),
        ...(bank?.length ? { bankComments: bank } : {}),
      };
      onChange([...annotations, next]);
      onActiveIdChange(id);
      setPendingSelection(null);
      setPendingComment('');
      (articleRef.current?.ownerDocument ?? document)
        .getSelection()
        ?.removeAllRanges();
    },
    [
      pendingSelection,
      pendingComment,
      reactId,
      authorUid,
      onChange,
      annotations,
      onActiveIdChange,
    ]
  );

  const closePopover = useCallback(() => {
    if (pendingSelection && pendingComment.trim()) {
      commitPending({ color: 'yellow', criteria: singleStrandTags });
    }
    setPendingSelection(null);
    setPendingComment('');
    setOpenedFromMarkId(null);
    onActiveIdChange(null);
  }, [
    pendingSelection,
    pendingComment,
    commitPending,
    singleStrandTags,
    onActiveIdChange,
  ]);

  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (!activeId && !pendingSelection) return;
      closePopover();
      e.stopPropagation();
    };
    containerEl.addEventListener('keydown', onKey);
    return () => containerEl.removeEventListener('keydown', onKey);
  }, [activeId, pendingSelection, closePopover]);

  const handleArticleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (justOpenedPendingRef.current) {
        justOpenedPendingRef.current = false;
        return;
      }
      const mark = (e.target as HTMLElement).closest('mark');
      if (mark) {
        const id = mark.getAttribute('data-annotation-id');
        if (!id || id === PREVIEW_ANNOTATION_ID) return;
        setPendingSelection(null);
        setPendingComment('');
        setOpenedFromMarkId(id);
        onActiveIdChange(id);
        (articleRef.current?.ownerDocument ?? document)
          .getSelection()
          ?.removeAllRanges();
        return;
      }
      if (!activeId && !pendingSelection) return;
      const sel = (
        articleRef.current?.ownerDocument ?? document
      ).getSelection();
      if (sel && !sel.isCollapsed) return;
      closePopover();
    },
    [activeId, pendingSelection, onActiveIdChange, closePopover]
  );

  const updateActiveAnnotation = useCallback(
    (patch: Partial<WrittenAnswerAnnotation>) => {
      if (!activeId) return;
      onChange(
        annotations.map((a) => (a.id === activeId ? { ...a, ...patch } : a))
      );
    },
    [activeId, annotations, onChange]
  );

  const deleteActive = useCallback(() => {
    if (!activeId) return;
    onChange(annotations.filter((a) => a.id !== activeId));
    onActiveIdChange(null);
  }, [activeId, annotations, onChange, onActiveIdChange]);

  const active = activeId
    ? (annotations.find((a) => a.id === activeId) ?? null)
    : null;

  const anchorId = pendingSelection ? PREVIEW_ANNOTATION_ID : activeId;
  const [anchorRect, setAnchorRect] = useState<AnnotationAnchorRect | null>(
    null
  );
  const lastScrolledIdRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const article = articleRef.current;
    if (!anchorId || !article) {
      lastScrolledIdRef.current = null;
      setAnchorRect(null);
      return undefined;
    }
    const mark = article.querySelector<HTMLElement>(
      `mark[data-annotation-id="${CSS.escape(anchorId)}"]`
    );
    if (!mark) {
      console.warn(
        '[AnnotatedResponseView] active annotation has no <mark> in DOM',
        anchorId
      );
      setAnchorRect(null);
      return undefined;
    }
    if (activeId && lastScrolledIdRef.current !== activeId) {
      lastScrolledIdRef.current = activeId;
      mark.scrollIntoView?.({ block: 'nearest' });
    }
    const measure = () => {
      const rects = mark.getClientRects();
      const r = rects.length > 0 ? rects[0] : mark.getBoundingClientRect();
      setAnchorRect((prev) =>
        prev &&
        prev.top === r.top &&
        prev.bottom === r.bottom &&
        prev.left === r.left &&
        prev.width === r.width
          ? prev
          : { top: r.top, bottom: r.bottom, left: r.left, width: r.width }
      );
    };
    measure();
    const win = article.ownerDocument.defaultView ?? window;
    win.addEventListener('scroll', measure, true);
    win.addEventListener('resize', measure);
    return () => {
      win.removeEventListener('scroll', measure, true);
      win.removeEventListener('resize', measure);
    };
  }, [anchorId, activeId, tree]);

  const popover = !anchorRect
    ? null
    : pendingSelection
      ? ({ kind: 'pending' } as const)
      : active
        ? ({ kind: 'active' } as const)
        : null;

  return (
    <div ref={containerRef} className="relative">
      <article
        ref={articleRef}
        {...tourTypeAttr('quiz-grading.annotate-text', 'quiz')}
        className="rich-text-content rounded-xl border border-slate-200 bg-white p-6 text-base leading-relaxed text-slate-800 max-w-none min-w-0 wrap-break-word cursor-text select-text"
        contentEditable={false}
        onBeforeInput={preventEdit}
        onPaste={preventEdit}
        onCut={preventEdit}
        onDrop={preventEdit}
        onDragStart={preventEdit}
        onMouseUp={handleMouseUp}
        onClick={handleArticleClick}
      >
        {tree}
      </article>
      {popover && anchorRect && (
        <AnchoredAnnotationEditor
          key={popover.kind === 'active' && active ? active.id : 'pending'}
          annotation={popover.kind === 'active' ? active : null}
          pendingCommentDraft={
            popover.kind === 'pending' ? pendingComment : undefined
          }
          onPendingCommentChange={
            popover.kind === 'pending' ? setPendingComment : undefined
          }
          selectedText={
            popover.kind === 'pending'
              ? plainText.slice(pendingSelection?.from, pendingSelection?.to)
              : active
                ? plainText.slice(active.from, active.to)
                : ''
          }
          anchorRect={anchorRect}
          onCommentChange={(v) =>
            updateActiveAnnotation({ comment: v.trim() || undefined })
          }
          onColorChange={(c) =>
            popover.kind === 'pending'
              ? commitPending({ color: c, criteria: singleStrandTags })
              : updateActiveAnnotation({ highlightColor: c })
          }
          rubric={rubric}
          pendingStrandTags={singleStrandTags}
          onToggleStrand={(criterionId) => {
            if (!rubric) return;
            if (popover.kind === 'pending' && singleStrandTags) {
              commitPending({ color: 'yellow', criteria: singleStrandTags });
              return;
            }
            if (popover.kind === 'pending') {
              const criteria = toggleStrandTag(undefined, criterionId, rubric);
              commitPending({ color: 'yellow', criteria });
              return;
            }
            if (!active) return;
            updateActiveAnnotation({
              rubricCriteria: toggleStrandTag(
                active.rubricCriteria,
                criterionId,
                rubric
              ),
            });
          }}
          onPendingBank={(item, comment) => {
            if (!bankApi) return;
            const patch = bankTogglePatch({ comment }, item, bankApi.bank);
            commitPending({
              color: patch.highlightColor ?? 'yellow',
              criteria: singleStrandTags,
              bank: patch.bankComments,
              comment: patch.comment ?? '',
            });
          }}
          onPatch={updateActiveAnnotation}
          onDelete={deleteActive}
          startInView={
            popover.kind === 'active' && active?.id === openedFromMarkId
          }
          onClose={closePopover}
        />
      )}
    </div>
  );
};

const AnchoredAnnotationEditor: React.FC<{
  annotation: WrittenAnswerAnnotation | null;
  pendingCommentDraft?: string;
  onPendingCommentChange?: (v: string) => void;
  selectedText: string;
  anchorRect: AnnotationAnchorRect;
  onCommentChange: (v: string) => void;
  onColorChange: (c: Color) => void;
  rubric?: Rubric;
  pendingStrandTags?: RubricStrandTag[];
  onToggleStrand: (criterionId: string) => void;
  onPendingBank: (item: CommentBankItem, comment: string) => void;
  onPatch: (patch: Partial<WrittenAnswerAnnotation>) => void;
  onDelete: () => void;
  onClose: () => void;
  startInView?: boolean;
}> = ({
  annotation,
  pendingCommentDraft,
  onPendingCommentChange,
  selectedText,
  anchorRect,
  onCommentChange,
  onColorChange,
  rubric,
  pendingStrandTags,
  onToggleStrand,
  onPendingBank,
  onPatch,
  onDelete,
  onClose,
  startInView = false,
}) => {
  const { t } = useTranslation();
  const isPending = annotation === null;
  const bankApi = useCommentBankContext();
  const [editDraft, setEditDraft] = useState<string>(annotation?.comment ?? '');
  const note = isPending ? (pendingCommentDraft ?? '') : editDraft;
  const tags = isPending ? undefined : annotation.bankComments;
  const [bankHidden, setBankHidden] = useBankListHidden();
  const bankSearch = !!bankApi && !bankHidden && bankApi.bank.items.length > 0;
  const bankQuery = bankSearch ? noteBankQuery(note, tags, bankApi.bank) : '';
  const toggleBank = (item: CommentBankItem) => {
    if (!bankApi) return;
    const adding = !tags?.some((tag) => tag.itemId === item.id);
    const base = adding && bankQuery ? noteWithoutQuery(note, bankQuery) : note;
    if (adding) bankApi.update((bank) => bumpBankUse(bank, item.id));
    if (isPending) {
      onPendingBank(item, base);
      return;
    }
    const patch = bankTogglePatch(
      { ...annotation, comment: base },
      item,
      bankApi.bank
    );
    if ('comment' in patch && (patch.comment ?? '') !== editDraft)
      setEditDraft(patch.comment ?? '');
    onPatch(patch);
  };
  const tagTopMatch = () => {
    if (!bankApi) return false;
    const match = topBankMatch(
      bankApi.bank,
      bankQuery,
      new Set(tags?.map((tag) => tag.itemId))
    );
    if (!match) return false;
    toggleBank(match);
    return true;
  };
  const [editing, setEditing] = useState(
    () => !startInView || isPending || !annotation?.comment?.trim()
  );
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelH, setPanelH] = useState(0);
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return undefined;
    const measure = () => setPanelH(el.scrollHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [editing]);
  const { win: view } = usePortalRoot();
  const shell = {
    label: 'Edit annotation',
    panelRef,
    className: 'fixed z-popover -translate-x-1/2',
    style: annotationPopoverStyle(anchorRect, panelH || 220, 'below', {
      width: view.innerWidth,
      height: view.innerHeight,
    }),
    onOutsideClick: onClose,
    rootProps: {
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
      onMouseUp: (e: React.MouseEvent) => e.stopPropagation(),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      },
    },
    anchors: {
      color: (c: Color) =>
        tourFieldAttr('quiz-grading.annotate-color', 'quiz', c),
      note: tourTypeAttr('quiz-grading.annotate-comment', 'quiz'),
      edit: tourTypeAttr('quiz-grading.annotate-edit', 'quiz'),
      delete: tourTypeAttr('quiz-grading.annotate-delete', 'quiz'),
      close: tourTypeAttr('quiz-grading.annotate-close', 'quiz'),
    },
  };
  if (!editing && annotation) {
    return (
      <PopoverLayer>
        <AnnotationPopover
          {...shell}
          view="note"
          note={annotation.comment ?? ''}
          beforeNote={
            <>
              <RubricStrandPills
                tags={annotation.rubricCriteria}
                tone="light"
              />
              <CommentBankPills
                tags={annotation.bankComments}
                bank={bankApi?.bank}
              />
            </>
          }
          onEdit={() => setEditing(true)}
          onDelete={onDelete}
        />
      </PopoverLayer>
    );
  }
  return (
    <PopoverLayer>
      <AnnotationPopover
        {...shell}
        view="edit"
        enterSaves
        color={annotation?.highlightColor}
        onColor={onColorChange}
        note={isPending ? (pendingCommentDraft ?? '') : editDraft}
        onNoteChange={(next) => {
          if (isPending) {
            onPendingCommentChange?.(next);
          } else {
            setEditDraft(next);
            onCommentChange(next);
          }
        }}
        autoFocusNote
        onNoteEnter={tagTopMatch}
        notePlaceholder={
          bankSearch
            ? t(
                'highlightNotes.notePlaceholderSearch',
                'Type a note or search comments'
              )
            : undefined
        }
        belowNote={
          bankApi && (
            <CommentBankInline
              value={tags}
              onToggle={toggleBank}
              query={bankQuery}
              hidden={bankHidden}
              onHiddenChange={setBankHidden}
              color={annotation?.highlightColor ?? 'yellow'}
              onSaved={(item) => {
                if (isPending) {
                  onPendingBank(item, note);
                  return;
                }
                onPatch({
                  bankComments: toggleBankTag(
                    annotation.bankComments,
                    item,
                    bankApi?.bank ?? { groups: [], items: [] }
                  ),
                });
              }}
            />
          )
        }
        onDelete={isPending ? undefined : onDelete}
        onClose={onClose}
        tools={
          <CopyTextButton
            text={selectedText}
            label={isPending ? 'Copy selected text' : 'Copy highlighted text'}
            copiedLabel="Copied"
            anchor={tourTypeAttr('quiz-grading.annotate-copy', 'quiz')}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 transition-colors"
            iconClassName="w-4 h-4"
          />
        }
        beforeNote={
          <>
            <RubricStrandChips
              rubric={rubric}
              value={isPending ? pendingStrandTags : annotation.rubricCriteria}
              onToggle={onToggleStrand}
            />
            {!isPending && (
              <CommentBankPills
                tags={annotation.bankComments}
                bank={bankApi?.bank}
              />
            )}
          </>
        }
        footer={
          isPending ||
          !bankApi ||
          bankSearch ||
          !editDraft.trim() ? undefined : (
            <SaveToBankButton
              text={editDraft}
              color={annotation.highlightColor ?? 'yellow'}
              onSaved={(item) =>
                onPatch({
                  bankComments: toggleBankTag(
                    annotation.bankComments,
                    item,
                    bankApi?.bank ?? { groups: [], items: [] }
                  ),
                })
              }
            />
          )
        }
      />
    </PopoverLayer>
  );
};

export default AnnotatedResponseView;

/**
 * Phase 2 surface for written-response annotations.
 *
 * In `mode="edit"` (teacher's grader):
 *  - Renders the frozen `gradingSnapshot` with existing marks via
 *    `renderAnnotatedSnapshot` (offsets computed against the snapshot's
 *    plaintext projection).
 *  - On mouseup with a non-empty selection, the editor popover opens
 *    anchored to the selection — but the annotation is NOT created
 *    until the teacher picks a color. Picking a color commits the
 *    highlight (carrying any text already typed into the comment
 *    textarea) and the popover stays open so the teacher can keep
 *    typing or change the color.
 *  - The same popover opens when the teacher clicks an existing
 *    highlight, anchored next to its `<mark>`.
 *  - Popover dismisses via X, Esc, Ctrl/Cmd+Enter inside the textarea,
 *    or clicking outside on bare text.
 *
 * In `mode="read"` (student review surface after publish):
 *  - Same snapshot rendered read-only.
 *  - Comments appear pinned in the right margin at the same vertical
 *    level as their highlight (with a simple collision-avoidance pass).
 *  - On narrow viewports the margin column stacks below the article as a
 *    plain list.
 *
 * The student's live `answer` field is never read here — the snapshot is
 * the only source of truth, which keeps annotation offsets stable even
 * if the teacher later unlocks the attempt and the student edits.
 */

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

// Module-level monotonic counter so back-to-back highlight actions
// inside the same millisecond can't collide on `id`. `useId()` makes
// the prefix unique across React component instances, but two
// annotations in the same modal share the same prefix — without a
// counter, two clicks within one ms would produce identical ids and
// silently overwrite each other in `annotationListsEqual`'s id Map
// and in the renderer's React keys.
let annotationSeq = 0;

interface BaseProps {
  snapshot: string;
  annotations: WrittenAnswerAnnotation[];
}

interface EditProps extends BaseProps {
  mode: 'edit';
  /** Teacher uid stamped on every new annotation. */
  authorUid: string;
  /** Called with the next annotation list whenever it changes. */
  onChange: (next: WrittenAnswerAnnotation[]) => void;
  /**
   * Controlled active-annotation id. The annotation editor popover renders
   * next to this mark; if `null`, no popover is open. The parent grader
   * sidebar drives this when the teacher clicks an annotation list item.
   */
  activeId: string | null;
  /** Called when the active annotation changes (click on mark, popover close, create-with-comment). */
  onActiveIdChange: (id: string | null) => void;
  /**
   * Effective rubric for this response (after per-student override
   * resolution). Strand-tagging chips only render when it has criteria.
   */
  rubric?: Rubric;
  /** With a one-strand rubric, every new highlight is tagged to that strand. */
  autoTagSingleStrand?: boolean;
}

interface ReadProps extends BaseProps {
  mode: 'read';
  /**
   * Render on a LIGHT surface (async / self-paced student review). Defaults to
   * the dark treatment so the live-ended review and existing call sites are
   * unchanged.
   */
  light?: boolean;
}

type Props = EditProps | ReadProps;

export const AnnotatedResponseView: React.FC<Props> = (props) => {
  if (props.mode === 'read') {
    return <ReadOnlyView {...props} />;
  }
  return <EditView {...props} />;
};

// ─── Read-only (student review) ─────────────────────────────────────────────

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
  // The mark/chip pair currently being pulsed after a click. Cleared a
  // short moment after the click so the highlight feels intentional
  // without lingering forever.
  const [pulsedId, setPulsedId] = useState<string | null>(null);
  // Position of each comment chip in the right margin. Recomputed when
  // the article reflows.
  const [pinnedTops, setPinnedTops] = useState<Record<string, number>>({});
  // `useMediaQuery` would be cleaner, but a one-off matchMedia read
  // avoids pulling in another hook. Mobile (<= md) falls back to a
  // stacked list because absolute-pinning has nowhere to anchor.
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

  // Parse the snapshot once per `snapshot` and re-walk only when
  // `annotations` change. Hover-induced state changes (and the
  // student's own `setHoveredId` updates) would otherwise re-DOMParse
  // the whole snapshot on every render.
  const parsedRoot = useMemo(() => parseSnapshotRoot(snapshot), [snapshot]);
  const tree = useMemo(
    () => renderAnnotatedSnapshot({ root: parsedRoot, annotations }),
    [parsedRoot, annotations]
  );

  // A tagged highlight earns a margin chip even with no comment — the
  // strand pills are the note in that case.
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

  // Measure each commented mark's vertical position relative to the
  // article and run a collision-avoidance pass so chips never overlap.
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
        // The annotation has a comment but no <mark> rendered for it —
        // either offsets pointed past the snapshot's plaintext length or
        // a future renderer change dropped it. Either way the comment
        // would silently disappear from the margin; surface it.
        console.warn(
          '[AnnotatedResponseView] annotated highlight has no <mark> in DOM',
          a.id
        );
        continue;
      }
      // Use the first client rect so a mark that wraps to a new line
      // anchors its comment to the FIRST visual line. The bounding rect
      // would span both lines and place the chip in the gap between.
      const rects = (mark as HTMLElement).getClientRects();
      const markRect = rects.length > 0 ? rects[0] : null;
      if (!markRect || (markRect.width === 0 && markRect.height === 0)) {
        continue;
      }
      const articleRect = article.getBoundingClientRect();
      rows.push({ id: a.id, top: markRect.top - articleRect.top });
    }
    rows.sort((a, b) => a.top - b.top);
    // Push down rows that would overlap the previous one.
    const next: Record<string, number> = {};
    let cursor = 0;
    for (const r of rows) {
      const top = Math.max(r.top, cursor);
      next[r.id] = top;
      cursor = top + COMMENT_CHIP_MIN_HEIGHT + COMMENT_CHIP_GAP;
    }
    // Skip the setState entirely when the result is identical so a
    // grader-side annotations array mutation that doesn't shift any
    // mark's position doesn't trigger a render cascade.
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

  // Hold the latest measurement callback in a ref so the long-lived
  // ResizeObserver effect below can invoke the current closure without
  // having to depend on `recomputePinnedTops` itself — depending on it
  // would re-create the observer on every annotation change.
  const recomputePinnedTopsRef = useRef(recomputePinnedTops);
  useEffect(() => {
    recomputePinnedTopsRef.current = recomputePinnedTops;
  }, [recomputePinnedTops]);

  // Measure the rendered article once it's in the DOM. The setState
  // inside `recomputePinnedTops` is the standard DOM-measurement
  // pattern (read layout in useLayoutEffect, project it into state) —
  // there's no external system to synchronize, so the lint rule fires
  // a false positive here.
  useLayoutEffect(() => {
    recomputePinnedTops();
  }, [recomputePinnedTops, tree]);

  // Re-measure when the article box itself changes size (font load,
  // viewport resize, content reflow). Observe once per mounted article;
  // the callback ref keeps the listener pointing at the latest closure
  // without churning observer subscriptions.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const article = articleRef.current;
    if (!article) return;
    const ro = new ResizeObserver(() => recomputePinnedTopsRef.current());
    ro.observe(article);
    return () => ro.disconnect();
  }, []);

  // Auto-clear the pulse after the animation finishes so a second click
  // on the same mark visibly re-triggers it. Watching `pulsedId` directly
  // means: (a) the cleanup function clears the timer on unmount, (b)
  // changing pulsedId mid-pulse (clicking a different mark) cleanly
  // cancels the previous timer via cleanup, (c) the click handler stays
  // a pure setter — no manual timer bookkeeping at the call site.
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

  // Stacked (mobile or no-comments) fallback layout.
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

  // Wide layout: comments pinned in the right margin, vertically aligned
  // with their highlight. Note the column is `relative` so absolute-pinned
  // chips position against it.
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
  /** When pinned, the chip uses absolute positioning at the supplied top. */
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

// ─── Edit (teacher grader) ──────────────────────────────────────────────────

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
  // True between a drag-completing `mouseup` and the synthetic `click`
  // that browsers fire on the same gesture. The popover's textarea
  // `autoFocus`-es when it mounts, which collapses the text selection
  // before our `click` handler runs — without this flag, the
  // bare-text click would interpret the collapsed selection as "user
  // clicked away" and dismiss the popover the mouseup just opened.
  const justOpenedPendingRef = useRef(false);

  // Pending text selection waiting for the teacher to pick a color.
  // Until they do, the annotation does NOT exist — the popover is
  // shown anchored to the selection rect, and the teacher can type
  // into the comment textarea ahead of picking a color. The first
  // color click commits both the highlight and the typed draft as a
  // new annotation, then the popover transitions to "editing an
  // existing annotation" mode.
  const [pendingSelection, setPendingSelection] = useState<{
    from: number;
    to: number;
  } | null>(null);
  // Comment text typed before a color is picked. Carried into the
  // annotation when the teacher commits a color. Cleared when the
  // popover dismisses or after a successful commit.
  const [pendingComment, setPendingComment] = useState('');
  // The highlight last opened by clicking it, which shows its saved note first.
  const [openedFromMarkId, setOpenedFromMarkId] = useState<string | null>(null);

  // Same memoization split as ReadOnlyView: parse once per snapshot,
  // re-walk on annotation changes. Critical in edit mode because the
  // popover comment editor calls `onChange` on every keystroke, so
  // `annotations` mutates per keypress and would otherwise re-
  // DOMParse the whole snapshot each time.
  const parsedRoot = useMemo(() => parseSnapshotRoot(snapshot), [snapshot]);
  const plainText = useMemo(() => htmlToPlainText(snapshot), [snapshot]);
  // While the teacher is mid-selection (pending state), inject a
  // synthetic annotation so the renderer shows a preview mark over
  // the drag range. The textarea's autoFocus collapses the native
  // browser selection an instant after mouseup, so without this
  // visual the teacher loses all feedback about what they highlighted
  // until they pick a color. The synthetic annotation is never
  // persisted — `commitPending` builds the real one from the same
  // offsets when a color is clicked.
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

  // Compute the plaintext offsets of the current text selection and
  // open the editor popover anchored to the selection rect. The
  // annotation is NOT created here — it's deferred until the teacher
  // picks a color, so the popover acts as a single point-of-decision
  // for color + comment instead of forcing a two-step (palette → edit)
  // flow.
  const bankApi = useCommentBankContext();

  const handleMouseUp = useCallback(() => {
    if (!articleRef.current || !containerRef.current) return;
    const selection = articleRef.current.ownerDocument.getSelection();
    if (!selection || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const offsets = getPlainTextOffsetFromRange(articleRef.current, range);
    if (!offsets) {
      // Surface this — a silently-no-op selection looks like the feature
      // is broken. Common cause: the selection straddles the article
      // and an adjacent element.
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
    // The synthetic `click` that follows this drag-completing mouseup
    // will see the textarea's autoFocus-collapsed selection — flag the
    // next click as "from this gesture" so handleArticleClick skips its
    // dismiss path. The setTimeout(0) clears the flag after the
    // immediate event-loop tick so a mouseup that never produces a
    // matching click (e.g. drag ends outside the article) doesn't
    // swallow a future, unrelated click.
    justOpenedPendingRef.current = true;
    setTimeout(() => {
      justOpenedPendingRef.current = false;
    }, 0);
  }, [onActiveIdChange]);

  // Commit a pending selection as a new annotation. Called when the
  // teacher picks the first color in the popover; carries any text
  // already typed in the textarea into the annotation's comment.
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
    // A note typed before a color is kept as a yellow highlight.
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

  // Dismiss the popover on Escape. Listener is scoped to the container
  // so an Escape pressed inside the grading sidebar (Points input,
  // Overall comment textarea) still bubbles to the parent modal's close
  // handler.
  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (!activeId && !pendingSelection) return;
      closePopover();
      // Only stop propagation when we actually handled the key, so the
      // parent modal can still close via Esc when nothing's open here.
      e.stopPropagation();
    };
    containerEl.addEventListener('keydown', onKey);
    return () => containerEl.removeEventListener('keydown', onKey);
  }, [activeId, pendingSelection, closePopover]);

  const handleArticleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      // Swallow the synthetic click that follows a drag-completing
      // mouseup. The selection is briefly collapsed by the textarea's
      // autoFocus, which would otherwise look like "user clicked
      // outside their selection" and dismiss the popover we just
      // opened.
      if (justOpenedPendingRef.current) {
        justOpenedPendingRef.current = false;
        return;
      }
      const mark = (e.target as HTMLElement).closest('mark');
      if (mark) {
        const id = mark.getAttribute('data-annotation-id');
        // Clicks on the synthetic preview mark are no-ops — the user
        // is just clicking on their own pending selection, the
        // popover is already open for it.
        if (!id || id === PREVIEW_ANNOTATION_ID) return;
        setPendingSelection(null);
        setPendingComment('');
        setOpenedFromMarkId(id);
        onActiveIdChange(id);
        // Clear any selection so a stray mouseup doesn't immediately
        // open the pending-selection popover.
        (articleRef.current?.ownerDocument ?? document)
          .getSelection()
          ?.removeAllRanges();
        return;
      }
      // Bare-text click — only dismiss if a popover is open and the
      // user isn't mid-selection.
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

  // The popover hangs from the active mark, or the preview mark while a selection is pending.
  const anchorId = pendingSelection ? PREVIEW_ANNOTATION_ID : activeId;
  const [anchorRect, setAnchorRect] = useState<AnnotationAnchorRect | null>(
    null
  );
  // The id we last scrolled to, so the effect below scrolls once per change
  // of active annotation rather than on every reflow.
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
    // The rubric panel's jump link can make a mark active outside the scrolled column.
    if (activeId && lastScrolledIdRef.current !== activeId) {
      lastScrolledIdRef.current = activeId;
      mark.scrollIntoView?.({ block: 'nearest' });
    }
    // The first line's rect, so a wrapped mark anchors to its first line.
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
        // The response is evidence: selectable for highlighting, never editable.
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
        // `key` remounts the popover when transitioning between
        // pending → editing or between two different active annotations,
        // so the internal `commentDraft` state resets cleanly without
        // a prop-sync dance in the parent. `popover.kind === 'active'`
        // statically narrows `active` to non-null (the popover memo
        // only sets `active` when `active && popoverPos`).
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
              // D4: tagging from pending mode commits the highlight the
              // same way a color click does, in the default yellow.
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

/** Positions the shared annotation popover beside a selection or highlight in the grader. */
const AnchoredAnnotationEditor: React.FC<{
  /** Existing annotation in edit mode; `null` in pending-selection mode. */
  annotation: WrittenAnswerAnnotation | null;
  /** Parent-owned note draft for pending mode (so it survives commit). */
  pendingCommentDraft?: string;
  onPendingCommentChange?: (v: string) => void;
  /** Plain text under the selection or highlight, for the copy button. */
  selectedText: string;
  /** Viewport rect of the text the popover hangs from. */
  anchorRect: AnnotationAnchorRect;
  onCommentChange: (v: string) => void;
  /** Color click. In pending mode this commits; in active mode it updates. */
  onColorChange: (c: Color) => void;
  rubric?: Rubric;
  pendingStrandTags?: RubricStrandTag[];
  onToggleStrand: (criterionId: string) => void;
  /** A bank item picked before the highlight exists: commits it with this note. */
  onPendingBank: (item: CommentBankItem, comment: string) => void;
  /** Applies bank changes to the existing highlight. */
  onPatch: (patch: Partial<WrittenAnswerAnnotation>) => void;
  onDelete: () => void;
  onClose: () => void;
  /** Opened by clicking the highlight: a saved note shows as text first. */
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
    // Words typed to find the comment give way to its text.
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
  // A saved note opens as plain text first, with Edit and Delete.
  const [editing, setEditing] = useState(
    () => !startInView || isPending || !annotation?.comment?.trim()
  );
  const panelRef = useRef<HTMLDivElement>(null);
  // Real panel height, so the popover sits fully above or below the text.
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
      // Clicks inside must not reach the article, which would close the popover.
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
      onMouseUp: (e: React.MouseEvent) => e.stopPropagation(),
      // The popover sits outside the response in the page, so it handles its own Escape.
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

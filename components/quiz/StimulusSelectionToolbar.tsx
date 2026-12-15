import { PopoverLayer } from '@/components/common/Popover';
import { Button } from '@/components/common/Button';
import { AnnotationPopover } from '@/components/common/annotations/AnnotationPopover';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Quote } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cleanQuoteText } from '@/utils/quizQuotes';
import {
  ANNOTATE_ROOT_ATTR,
  NOTE_MAX_LENGTH,
  annotationAt,
  spansFromRange,
  textOffsetIn,
  type AnnotationSpan,
  type HighlightColor,
} from '@/utils/stimulusAnnotations';
import { tourAttr } from '@/config/tourAnchors';
import type { StimulusAnnotations } from './useStimulusAnnotations';
import { rangeForAnnotation } from './useStimulusHighlightPainter';

const QUOTABLE_SELECTOR = '[data-stimulus-quotable="true"]';
const POPOVER_GAP_PX = 4;

type Rect = { top: number; bottom: number; left: number; width: number };

type SelectionTarget = {
  stimulusId: string;
  text: string;
  spans: AnnotationSpan[];
  rect: Rect;
};

type Mode =
  | { kind: 'selection'; target: SelectionTarget }
  | { kind: 'edit'; id: string; focus: boolean }
  | { kind: 'view'; id: string };

const toRect = (r: DOMRect): Rect => ({
  top: r.top,
  bottom: r.bottom,
  left: r.left,
  width: r.width,
});

function readSelection(withSpans: boolean): SelectionTarget | null {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  const host = (
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement
  )?.closest<HTMLElement>(QUOTABLE_SELECTOR);
  const stimulusId = host?.dataset.stimulusId;
  if (!host || !stimulusId) return null;
  const text = cleanQuoteText(sel.toString());
  if (!text) return null;
  const r = range.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return {
    stimulusId,
    text,
    spans: withSpans ? spansFromRange(range, host, stimulusId) : [],
    rect: toRect(r),
  };
}

type CaretDoc = Document & {
  caretPositionFromPoint?: (
    x: number,
    y: number
  ) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as CaretDoc;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = doc.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

/** Highlight, note and quote tools over text a student selects in a stimulus. */
export const StimulusSelectionToolbar: React.FC<{
  /** Present when the current question takes a written answer with passage quotes. */
  onQuote?: (quote: { stimulusId: string; text: string }) => void;
  /** Present when the teacher allows highlights and notes. */
  annotations?: StimulusAnnotations;
}> = ({ onQuote, annotations }) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode | null>(null);
  const [draft, setDraft] = useState('');
  const [, setTick] = useState(0);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Real panel height, so the tools sit fully above or below the text and never on it.
  const [panelH, setPanelH] = useState(0);
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const measure = () => setPanelH(el.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);
  // Touch browsers may clear the selection mid-tap; hold the tools until the press ends.
  const pressingRef = useRef(false);
  const modeRef = useRef(mode);
  const latest = useRef({ annotations, highlightsOn: !!annotations });
  React.useLayoutEffect(() => {
    modeRef.current = mode;
    latest.current = { annotations, highlightsOn: !!annotations };
  });

  useEffect(() => {
    let frame = 0;
    const update = () => {
      if (pressingRef.current) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const current = modeRef.current;
        // Typing a note never closes the tools.
        if (
          current?.kind !== 'selection' &&
          panelRef.current?.contains(document.activeElement)
        )
          return;
        const target = readSelection(latest.current.highlightsOn);
        if (target) setMode({ kind: 'selection', target });
        else if (current?.kind === 'selection') setMode(null);
      });
    };
    let scrollFrame = 0;
    const reposition = () => {
      if (!modeRef.current) return;
      if (modeRef.current.kind === 'selection') update();
      else {
        cancelAnimationFrame(scrollFrame);
        scrollFrame = requestAnimationFrame(() => setTick((n) => n + 1));
      }
    };
    // A tap on a highlight opens its tools; a tap elsewhere closes them.
    const onClick = (e: MouseEvent) => {
      const node = e.target as Node;
      // A press inside the tools can swap the pressed button out before this runs.
      if (!node.isConnected || panelRef.current?.contains(node)) return;
      const sel = document.getSelection();
      if (sel && !sel.isCollapsed) return;
      const api = latest.current.annotations;
      const host = (e.target as Element | null)?.closest?.(QUOTABLE_SELECTOR);
      const stimulusId = (host as HTMLElement | null)?.dataset.stimulusId;
      if (api && host && stimulusId) {
        const caret = caretAt(e.clientX, e.clientY);
        const root = caret
          ? (caret.node instanceof Element
              ? caret.node
              : caret.node.parentElement
            )?.closest<HTMLElement>(`[${ANNOTATE_ROOT_ATTR}]`)
          : null;
        const part = root?.getAttribute(ANNOTATE_ROOT_ATTR);
        if (caret && root && part && host.contains(root)) {
          const offset = textOffsetIn(root, caret.node, caret.offset);
          const hit = annotationAt(api.list, stimulusId, part, offset);
          if (hit) {
            setDraft(hit.note ?? '');
            setMode(
              hit.note
                ? { kind: 'view', id: hit.id }
                : { kind: 'edit', id: hit.id, focus: false }
            );
            return;
          }
        }
      }
      if (modeRef.current && modeRef.current.kind !== 'selection')
        setMode(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && modeRef.current) setMode(null);
      else update();
    };
    document.addEventListener('selectionchange', update);
    document.addEventListener('pointerup', update);
    document.addEventListener('keyup', onKey);
    document.addEventListener('click', onClick);
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollFrame);
      document.removeEventListener('selectionchange', update);
      document.removeEventListener('pointerup', update);
      document.removeEventListener('keyup', onKey);
      document.removeEventListener('click', onClick);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, []);

  if (!mode) return null;
  if (mode.kind === 'selection' && !onQuote && mode.target.spans.length === 0)
    return null;

  const annotation =
    mode.kind === 'selection'
      ? undefined
      : annotations?.list.find((a) => a.id === mode.id);
  if (mode.kind !== 'selection' && (!annotation || !annotations)) return null;

  let rect: Rect | null = null;
  if (mode.kind === 'selection') rect = mode.target.rect;
  else if (annotation) {
    const range = rangeForAnnotation(annotation);
    const r = range?.getBoundingClientRect();
    if (r && (r.width > 0 || r.height > 0)) rect = toRect(r);
  }
  if (!rect) return null;

  const coarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  // The real height once measured; a guess only decides the side on first paint.
  const panelHeight = panelH || (mode.kind === 'view' ? 120 : 160);
  const fitsAbove = rect.top - panelHeight - POPOVER_GAP_PX >= 8;
  const fitsBelow =
    rect.bottom + POPOVER_GAP_PX + panelHeight <= window.innerHeight - 8;
  // Touch browsers draw their own copy menu above a selection, so go below there.
  const below = coarse
    ? fitsBelow || !fitsAbove
    : !fitsAbove && (fitsBelow || window.innerHeight - rect.bottom > rect.top);
  const half = 144;
  const left = Math.min(
    Math.max(rect.left + rect.width / 2, half + 8),
    window.innerWidth - half - 8
  );
  // Above pins the panel's bottom edge to the text, so its height never opens a gap.
  const position: React.CSSProperties = below
    ? {
        left,
        top: Math.max(
          8,
          Math.min(
            rect.bottom + POPOVER_GAP_PX,
            window.innerHeight - panelHeight - 8
          )
        ),
      }
    : {
        left,
        bottom: Math.max(8, window.innerHeight - rect.top + POPOVER_GAP_PX),
      };

  // Keep the passage selection alive through a press on the tools.
  const holdSelection = {
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('textarea')) return;
      e.preventDefault();
      pressingRef.current = true;
    },
    onPointerCancel: () => {
      pressingRef.current = false;
    },
    onPointerLeave: () => {
      pressingRef.current = false;
    },
    // Every press ends in a click, so the hold never outlives a button.
    onClick: () => {
      pressingRef.current = false;
    },
    onMouseDown: (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest('textarea')) return;
      e.preventDefault();
    },
  };

  const done = () => {
    pressingRef.current = false;
    document.getSelection()?.removeAllRanges();
  };

  const anchors = {
    color: () => tourAttr('student.quiz.highlight-color'),
    note: tourAttr('student.quiz.highlight-note-field'),
    edit: tourAttr('student.quiz.highlight-note'),
    delete: tourAttr('student.quiz.highlight-remove'),
    close: tourAttr('student.quiz.highlight-close'),
  };
  const shell = {
    label: t('quizHighlights.tools', 'Stimulus tools'),
    anchors,
    className: 'fixed z-popover -translate-x-1/2',
    style: position,
    rootProps: {
      ...holdSelection,
      'data-testid': 'stimulus-selection-toolbar',
    } as React.HTMLAttributes<HTMLDivElement>,
  };
  const close = () => {
    done();
    setMode(null);
  };

  if (mode.kind === 'view' && annotation && annotations) {
    return (
      <PopoverLayer>
        <AnnotationPopover
          {...shell}
          panelRef={panelRef}
          view="note"
          note={annotation.note ?? ''}
          onEdit={() => {
            setDraft(annotation.note ?? '');
            setMode({ kind: 'edit', id: annotation.id, focus: true });
          }}
          onDelete={() => {
            annotations.remove(annotation.id);
            setMode(null);
          }}
        />
      </PopoverLayer>
    );
  }

  const canHighlight =
    !!annotations &&
    (mode.kind !== 'selection' || mode.target.spans.length > 0);
  const quoteTarget = mode.kind === 'selection' ? mode.target : undefined;
  const quoteButton = quoteTarget && onQuote && (
    <Button
      {...tourAttr('student.quiz.quote-selection')}
      data-testid="stimulus-quote-button"
      textCase="sentence"
      size="sm"
      variant="outline"
      fullWidth
      className="[-webkit-tap-highlight-color:transparent]"
      icon={<Quote className="w-4 h-4" aria-hidden />}
      onClick={() => {
        close();
        onQuote({
          stimulusId: quoteTarget.stimulusId,
          text: quoteTarget.text,
        });
      }}
    >
      {t('quizQuotes.addToResponse', 'Add to response')}
    </Button>
  );

  // Quote only: no highlight tools on this text.
  if (!canHighlight || !annotations) {
    return (
      <PopoverLayer>
        <div
          {...shell.rootProps}
          ref={panelRef}
          role="toolbar"
          aria-label={shell.label}
          style={position}
          className="fixed z-popover -translate-x-1/2 rounded-2xl bg-white p-2 shadow-lg ring-1 ring-black/10"
        >
          {quoteButton}
        </div>
      </PopoverLayer>
    );
  }

  // A selection becomes a highlight on the first color or on starting a note.
  const ensureHighlight = (color: HighlightColor): string | undefined => {
    if (mode.kind !== 'selection') return annotation?.id;
    const id = annotations.highlight(mode.target.spans, color);
    done();
    return id;
  };

  return (
    <PopoverLayer>
      <AnnotationPopover
        {...shell}
        panelRef={panelRef}
        view="edit"
        color={annotation?.color}
        onColor={(c) => {
          if (annotation) {
            annotations.setColor(annotation.id, c);
            return;
          }
          const id = ensureHighlight(c);
          setDraft('');
          if (id) setMode({ kind: 'edit', id, focus: false });
        }}
        note={mode.kind === 'selection' ? '' : draft}
        noteMaxLength={NOTE_MAX_LENGTH}
        autoFocusNote={mode.kind === 'edit' && mode.focus}
        onNoteFocus={() => {
          if (mode.kind !== 'selection') return;
          const id = ensureHighlight('yellow');
          setDraft('');
          if (id) setMode({ kind: 'edit', id, focus: true });
        }}
        onNoteChange={(v) => {
          setDraft(v);
          if (annotation) annotations.setNote(annotation.id, v);
        }}
        onDelete={
          annotation
            ? () => {
                annotations.remove(annotation.id);
                setMode(null);
              }
            : undefined
        }
        onClose={close}
        footer={quoteButton}
      />
    </PopoverLayer>
  );
};

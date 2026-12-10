import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { TextAreaField } from '@/components/common/TextField';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Quote, StickyNote, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cleanQuoteText } from '@/utils/quizQuotes';
import {
  ANNOTATE_ROOT_ATTR,
  HIGHLIGHT_COLORS,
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
const POPOVER_GAP_PX = 8;

type Rect = { top: number; bottom: number; left: number; width: number };

type SelectionTarget = {
  stimulusId: string;
  text: string;
  spans: AnnotationSpan[];
  rect: Rect;
};

type Mode =
  | { kind: 'selection'; target: SelectionTarget }
  | { kind: 'existing'; id: string }
  | { kind: 'note'; id: string };

const SWATCH_CLS: Record<HighlightColor, string> = {
  yellow: 'bg-yellow-300',
  blue: 'bg-sky-300',
  pink: 'bg-pink-300',
};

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

/** Floating tools over text a student selects in a passage or PDF: highlight, note, and quote. */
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
        if (current?.kind === 'note') return;
        const target = readSelection(latest.current.highlightsOn);
        if (target) setMode({ kind: 'selection', target });
        else if (current?.kind === 'selection') setMode(null);
      });
    };
    const reposition = () => {
      if (modeRef.current?.kind === 'selection') update();
      else setTick((n) => n + 1);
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
            setMode({ kind: 'existing', id: hit.id });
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
  if (mode.kind !== 'selection' && !annotation) return null;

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
  const panelHeight = Math.max(panelH, mode.kind === 'note' ? 210 : 52);
  const fitsAbove = rect.top - panelHeight - POPOVER_GAP_PX >= 8;
  const fitsBelow =
    rect.bottom + POPOVER_GAP_PX + panelHeight <= window.innerHeight - 8;
  // Touch browsers draw their own copy menu above a selection, so go below there.
  const below = coarse
    ? fitsBelow || !fitsAbove
    : !fitsAbove && (fitsBelow || window.innerHeight - rect.bottom > rect.top);
  const top = below
    ? Math.min(
        rect.bottom + POPOVER_GAP_PX,
        window.innerHeight - panelHeight - 8
      )
    : rect.top - panelHeight - POPOVER_GAP_PX;
  const half = mode.kind === 'note' ? 160 : 150;
  const left = Math.min(
    Math.max(rect.left + rect.width / 2, half + 8),
    window.innerWidth - half - 8
  );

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
    onMouseDown: (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest('textarea')) return;
      e.preventDefault();
    },
  };

  const done = () => {
    pressingRef.current = false;
    document.getSelection()?.removeAllRanges();
  };

  const colorLabel = (c: HighlightColor) =>
    ({
      yellow: t('quizHighlights.yellow', 'Yellow highlight'),
      blue: t('quizHighlights.blue', 'Blue highlight'),
      pink: t('quizHighlights.pink', 'Pink highlight'),
    })[c];

  const openNote = (id: string | undefined, current = '') => {
    if (!id) return;
    setDraft(current);
    setMode({ kind: 'note', id });
  };

  const swatches = annotations &&
    (mode.kind !== 'selection' || mode.target.spans.length > 0) && (
      <div className="flex items-center gap-1.5">
        {HIGHLIGHT_COLORS.map((c) => {
          const active = annotation?.color === c;
          return (
            <button
              {...tourAttr('student.quiz.highlight-color')}
              key={c}
              type="button"
              aria-label={colorLabel(c)}
              aria-pressed={active}
              title={colorLabel(c)}
              onClick={() => {
                if (mode.kind === 'selection') {
                  annotations.highlight(mode.target.spans, c);
                  done();
                  setMode(null);
                } else if (annotation) {
                  annotations.setColor(annotation.id, c);
                }
              }}
              className={`relative touch-target-expand flex h-8 w-8 items-center justify-center rounded-full ring-1 ring-black/15 transition-transform enabled:active:scale-95 [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary ${SWATCH_CLS[c]}`}
            >
              {active && (
                <Check className="h-4 w-4 text-slate-900" aria-hidden />
              )}
            </button>
          );
        })}
      </div>
    );

  let body: React.ReactNode;
  if (mode.kind === 'note' && annotation && annotations) {
    body = (
      <form
        className="flex w-[300px] max-w-[calc(100vw-16px)] flex-col gap-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          annotations.setNote(annotation.id, draft);
          setMode({ kind: 'existing', id: annotation.id });
        }}
      >
        <TextAreaField
          anchor={tourAttr('student.quiz.highlight-note-field')}
          label={t('quizHighlights.note', 'Note')}
          labelHidden
          placeholder={t('quizHighlights.notePlaceholder', 'Type a note')}
          value={draft}
          maxLength={NOTE_MAX_LENGTH}
          rows={3}
          autoFocus
          onChange={setDraft}
          resize="none"
        />
        <div className="flex justify-end gap-2">
          <Button
            {...tourAttr('student.quiz.highlight-note-cancel')}
            variant="quiet"
            size="sm"
            textCase="sentence"
            onClick={() => setMode({ kind: 'existing', id: annotation.id })}
          >
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            {...tourAttr('student.quiz.highlight-note-save')}
            type="submit"
            size="sm"
            textCase="sentence"
          >
            {t('quizHighlights.saveNote', 'Save note')}
          </Button>
        </div>
      </form>
    );
  } else {
    const quoteTarget = mode.kind === 'selection' ? mode.target : undefined;
    body = (
      <div className="flex flex-col">
        {annotation?.note && (
          <p
            data-testid="stimulus-highlight-note"
            className="max-w-[300px] whitespace-pre-wrap break-words border-b border-slate-200 px-3 py-2 text-sm text-slate-800"
          >
            {annotation.note}
          </p>
        )}
        <div className="flex items-center gap-2 px-2 py-1.5">
          {swatches}
          {annotations &&
            (mode.kind !== 'selection' || mode.target.spans.length > 0) && (
              <IconButton
                {...tourAttr('student.quiz.highlight-note')}
                icon={<StickyNote className="h-4 w-4" />}
                label={
                  annotation?.note
                    ? t('quizHighlights.editNote', 'Edit note')
                    : t('quizHighlights.addNote', 'Add note')
                }
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (mode.kind === 'selection') {
                    const id = annotations.highlight(
                      mode.target.spans,
                      'yellow'
                    );
                    done();
                    openNote(id);
                  } else if (annotation) {
                    openNote(annotation.id, annotation.note);
                  }
                }}
              />
            )}
          {annotation && annotations && (
            <IconButton
              {...tourAttr('student.quiz.highlight-remove')}
              icon={<Trash2 className="h-4 w-4" />}
              label={t('quizHighlights.remove', 'Remove highlight')}
              variant="danger"
              size="sm"
              onClick={() => {
                annotations.remove(annotation.id);
                setMode(null);
              }}
            />
          )}
          {quoteTarget && onQuote && (
            <Button
              {...tourAttr('student.quiz.quote-selection')}
              data-testid="stimulus-quote-button"
              textCase="sentence"
              shape="pill"
              size="sm"
              className="h-9 [-webkit-tap-highlight-color:transparent]"
              onClick={() => {
                done();
                setMode(null);
                onQuote({
                  stimulusId: quoteTarget.stimulusId,
                  text: quoteTarget.text,
                });
              }}
            >
              <Quote className="w-4 h-4" aria-hidden />
              {t('quizQuotes.addToResponse', 'Add to response')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return createPortal(
    <div
      ref={panelRef}
      role="toolbar"
      aria-label={t('quizHighlights.tools', 'Passage tools')}
      data-testid="stimulus-selection-toolbar"
      style={{ top, left }}
      className="fixed z-1000 -translate-x-1/2 rounded-2xl bg-white text-slate-800 shadow-lg ring-1 ring-black/10"
      {...holdSelection}
    >
      {body}
    </div>,
    document.body
  );
};

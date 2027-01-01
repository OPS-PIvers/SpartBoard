import { logError } from '@/utils/logError';
import { Button } from '@/components/common/Button';
import React, {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  Bold,
  GripHorizontal,
  Heading1,
  Heading2,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Sigma,
  Underline,
} from 'lucide-react';
import { sanitizeQuizResponse } from '@/utils/security';
import type { EditorDictation } from '@/utils/speechToText/types';
import { useDictation } from '@/hooks/useDictation';
import { DictateButton } from '@/components/common/dictate/DictateButton';
import { TidyUpButton } from '@/components/common/dictate/TidyUpButton';
import {
  TidyUpNotice,
  TidyUpPreview,
} from '@/components/common/dictate/TidyUpPreview';
import { useSpeechToTextSettings } from '@/hooks/useSpeechToTextSettings';
import {
  buildDictatedPassage,
  caretEndsPassage,
  latestDictatedRun,
  passageIntact,
  removePieces,
  replacePieces,
  type DictatedPassage,
} from '@/utils/speechToText/dictatedPassage';
import {
  callTidyDictation,
  isTidyUpOff,
  markTidyUpOff,
} from '@/utils/speechToText/paidCalls';
import { TIDY_MAX_CHARS } from '@/config/speechToText';
import { useTranslation } from 'react-i18next';
import { dispatchDictation } from '@/utils/inputSignals';
import {
  ensureTopLevelBlocks,
  needsBlockNormalization,
  normalizeEditorBlocks,
} from '@/utils/contentEditableBlocks';
import { toggleList } from '@/utils/contentEditableLists';
import {
  applyWritingBlockOp,
  type WritingBlockOp,
} from '@/utils/writingBlocks';
import {
  WritingHistory,
  historyStepOf,
  type HistoryStep,
} from '@/utils/writingHistory';
import { installDragSelectEnhancer } from '@/utils/contentEditableDragSelect';
import { countWords } from '@/utils/wordCount';
import { QUOTE_ATTR, buildQuoteNodes } from '@/utils/quizQuotes';
import { wordCounterLabel, wordLimitStatus } from '@/utils/wordLimit';
import { MATH_ATTR } from '@/utils/mathAnswer';
import {
  MATH_PLAIN_ATTR,
  drawMathChips,
  plainMathHtml,
} from '@/components/student/keyboards/mathChips';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

const MathAnswerField = React.lazy(
  () => import('@/components/student/keyboards/MathAnswerField')
);

function lockMathChips(root: HTMLElement): void {
  for (const el of Array.from(root.querySelectorAll(`span[${MATH_ATTR}]`))) {
    el.setAttribute('contenteditable', 'false');
  }
}

interface WrittenResponseEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
  spellCheck?: boolean;
  disabled?: boolean;
  blockClipboard?: boolean;
  questionKey: string;
  light?: boolean;
  mathEnabled?: boolean;
  allowInsert?: (
    text: string,
    via: 'paste' | 'drop' | 'drag-inside'
  ) => boolean;
  onCopyText?: (text: string) => void;
  blockContextMenu?: boolean;
  minHeightPx?: number;
  dimWhenDisabled?: boolean;
  headingsAndIndent?: boolean;
  dictation?: EditorDictation;
  ref?: React.Ref<WrittenResponseEditorHandle>;
}

export interface WrittenResponseEditorHandle {
  insertQuote: (quote: { stimulusId: string; text: string }) => void;
  appendResponse: (html: string) => void;
}

const BLOCK_SELECTOR = 'p, h2, h3, li, div, blockquote';
const insideIndent = (block: Node, side: 'first' | 'last'): Node => {
  let at = block;
  while (at instanceof Element && at.tagName === 'BLOCKQUOTE') {
    const next = side === 'last' ? at.lastElementChild : at.firstElementChild;
    if (!next) break;
    at = next;
  }
  return at;
};

const ENGLISH_ONLY: readonly string[] = ['en'];
const DICTATION_UNDO_DEPTH = 20;

type TidyState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'same' }
  | { kind: 'failed' }
  | { kind: 'preview'; run: DictatedPassage[]; before: string; after: string }
  | { kind: 'done'; passage: DictatedPassage; original: string };

const TIDY_IDLE: TidyState = { kind: 'idle' };

const ESSAY_MIN_HEIGHT_PX = 352;
const MAX_HEIGHT_PX_CAP = 900;
const KEYBOARD_RESIZE_STEP_PX = 32;
const INTERIM_ROOM_PX = 48;

const WrittenResponseEditorInner: React.FC<
  Omit<WrittenResponseEditorProps, 'questionKey'>
> = ({
  value,
  onChange,
  placeholder,
  minWords,
  maxWords,
  enforceWordLimit,
  spellCheck = true,
  disabled,
  blockClipboard,
  light = false,
  mathEnabled = false,
  allowInsert,
  onCopyText,
  blockContextMenu = false,
  minHeightPx,
  dimWhenDisabled = true,
  headingsAndIndent = false,
  dictation,
  ref,
}) => {
  const { t } = useTranslation();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [mathDraft, setMathDraft] = useState<{
    editing: boolean;
    latex: string;
    plain: string;
  } | null>(null);
  const editingChipRef = useRef<HTMLElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [wordCount, setWordCount] = useState(() => countWords(value));
  const [isEmpty, setIsEmpty] = useState(() => !value.trim());
  const [history] = useState(() =>
    headingsAndIndent ? new WritingHistory() : null
  );

  const minHeight = minHeightPx ?? ESSAY_MIN_HEIGHT_PX;
  const draggingInsideRef = useRef(false);
  const [heightPx, setHeightPx] = useState<number>(minHeight);
  const maxHeight = (): number => {
    if (typeof window === 'undefined') return MAX_HEIGHT_PX_CAP;
    return Math.min(MAX_HEIGHT_PX_CAP, Math.round(window.innerHeight * 0.7));
  };

  const dragStateRef = useRef<{ startY: number; startHeight: number } | null>(
    null
  );
  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    dragStateRef.current = {
      startY: e.clientY,
      startHeight: heightPx,
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current;
    if (!state) return;
    const delta = e.clientY - state.startY;
    const next = Math.max(
      minHeight,
      Math.min(maxHeight(), state.startHeight + delta)
    );
    setHeightPx(next);
  };
  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStateRef.current) {
      try {
        (e.currentTarget as Element).releasePointerCapture(e.pointerId);
      } catch (err) {
        if (!(
          err instanceof DOMException && err.name === 'InvalidStateError'
        )) {
          console.warn(
            '[WrittenResponseEditor] unexpected releasePointerCapture error',
            err
          );
        }
      }
      dragStateRef.current = null;
    }
  };
  const handleHandleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHeightPx((h) => Math.min(maxHeight(), h + KEYBOARD_RESIZE_STEP_PX));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHeightPx((h) => Math.max(minHeight, h - KEYBOARD_RESIZE_STEP_PX));
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setHeightPx((h) => Math.max(minHeight, Math.min(h, maxHeight())));
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, [minHeight]);

  useEffect(() => {
    if (!editorRef.current) return undefined;
    return installDragSelectEnhancer(editorRef.current);
  }, []);

  const drawSaved = (el: HTMLDivElement, html: string) => {
    el.innerHTML = html;
    normalizeEditorBlocks(el, { wrapTag: 'p' });
    lockMathChips(el);
    void drawMathChips(el);
  };

  useEffect(() => {
    if (!editorRef.current) return;
    const initial = sanitizeQuizResponse(value, { headingsAndIndent });
    drawSaved(editorRef.current, initial);
    history?.reset(initial);
    setWordCount(countWords(initial));
    setIsEmpty(!editorRef.current.textContent?.trim());
    // We intentionally don't depend on `value` — the `questionKey`-driven
    // remount in the parent handles "load a different student's response."
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onSelectionChange = () => {
      const sel = document.getSelection();
      const el = editorRef.current;
      if (!sel || sel.rangeCount === 0 || !el) return;
      const range = sel.getRangeAt(0);
      if (el.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange();
        history?.noteCaret(el);
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () =>
      document.removeEventListener('selectionchange', onSelectionChange);
  }, [history]);

  const handleInput = (e?: React.InputEvent<HTMLDivElement>) => {
    if (!editorRef.current) return;
    if (needsBlockNormalization(editorRef.current, { wrapTag: 'p' })) {
      normalizeEditorBlocks(editorRef.current, { wrapTag: 'p' });
    }
    const raw = plainMathHtml(editorRef.current);
    const clean = sanitizeQuizResponse(raw, { headingsAndIndent });
    setWordCount(countWords(clean));
    setIsEmpty(!editorRef.current.textContent?.trim());
    history?.record(
      editorRef.current,
      clean,
      e?.nativeEvent ?? null,
      Date.now()
    );
    onChange(clean);
  };

  const stepHistory = (step: HistoryStep) => {
    const el = editorRef.current;
    if (!el || !history || disabled) return;
    if (history.step(el, step, (html) => drawSaved(el, html)))
      el.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: step })
      );
  };

  const handleHistoryKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = historyStepOf(e);
    if (!step || e.nativeEvent.isComposing) return;
    e.preventDefault();
    stepHistory(step);
  };

  const onHistoryInput = useEffectEvent((e: InputEvent) => {
    if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') {
      if (editorRef.current) history?.beforeInput(editorRef.current);
      return;
    }
    e.preventDefault();
    stepHistory(e.inputType);
  });
  useEffect(() => {
    const el = editorRef.current;
    if (!el || !history) return undefined;
    const onBeforeInput = (e: InputEvent) => onHistoryInput(e);
    el.addEventListener('beforeinput', onBeforeInput);
    return () => el.removeEventListener('beforeinput', onBeforeInput);
  }, [history]);

  const insertionRange = (create: boolean): Range | null => {
    const el = editorRef.current;
    if (!el) return null;
    let range = savedRangeRef.current?.cloneRange() ?? null;
    if (!range || !el.contains(range.commonAncestorContainer)) {
      const block =
        el.lastElementChild ??
        (create ? el.appendChild(document.createElement('p')) : null);
      if (!block) return null;
      range = document.createRange();
      range.selectNodeContents(insideIndent(block, 'last'));
      range.collapse(false);
    }
    if (range.startContainer === el) {
      const prev = el.childNodes[range.startOffset - 1];
      const next = el.childNodes[range.startOffset];
      const block = prev ?? next;
      if (block instanceof Element) {
        range = document.createRange();
        range.selectNodeContents(
          insideIndent(block, block === prev ? 'last' : 'first')
        );
        range.collapse(block !== prev);
      }
    }
    const startEl =
      range.startContainer instanceof Element
        ? range.startContainer
        : range.startContainer.parentElement;
    const insideQuote = startEl?.closest(
      `span[${QUOTE_ATTR}], span[${MATH_ATTR}]`
    );
    if (insideQuote && el.contains(insideQuote)) {
      range.setStartAfter(insideQuote);
      range.collapse(true);
    }
    range.collapse(false);
    return range;
  };

  const placeNodes = (
    nodes: Node[],
    options: { autoSpace?: boolean; beforeInsert?: () => void } = {}
  ) => {
    const el = editorRef.current;
    if (!el || disabled || nodes.length === 0) return;
    const range = insertionRange(true);
    if (!range) return;
    const { startContainer, startOffset } = range;
    const before =
      startContainer.nodeType === Node.TEXT_NODE
        ? (startContainer.textContent ?? '').slice(0, startOffset)
        : (startContainer.childNodes[startOffset - 1]?.textContent ?? '');
    if (options.autoSpace !== false && before && !/\s$/.test(before)) {
      nodes.unshift(document.createTextNode(' '));
    }
    options.beforeInsert?.();
    const fragment = document.createDocumentFragment();
    fragment.append(...nodes);
    range.insertNode(fragment);
    el.focus();
    const caret = document.createRange();
    caret.setStartAfter(nodes[nodes.length - 1]);
    caret.collapse(true);
    const sel = document.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(caret);
    savedRangeRef.current = caret.cloneRange();
    handleInput();
  };

  const dictatedRef = useRef<DictatedPassage[]>([]);
  const [hasDictated, setHasDictated] = useState(false);
  const [tidy, setTidy] = useState<TidyState>(TIDY_IDLE);
  const [tidyOff, setTidyOff] = useState(isTidyUpOff);

  const insertDictated = (text: string) => {
    const el = editorRef.current;
    if (!el || disabled || !text) return;
    const passage = buildDictatedPassage(document, text);
    placeNodes(
      passage.pieces.map((p) => p.node),
      {
        autoSpace: false,
        beforeInsert: () => {
          dictation?.onInsert?.(text);
          dispatchDictation(el, 'before', 0);
        },
      }
    );
    dictatedRef.current = [...dictatedRef.current, passage].slice(
      -DICTATION_UNDO_DEPTH
    );
    setHasDictated(true);
    setTidy(TIDY_IDLE);
    dispatchDictation(el, 'after', [...text].length);
  };

  const undoDictated = () => {
    const el = editorRef.current;
    const passage = dictatedRef.current[dictatedRef.current.length - 1];
    if (!el || disabled || !passage) return;
    dictatedRef.current = dictatedRef.current.slice(0, -1);
    setHasDictated(dictatedRef.current.length > 0);
    setTidy(TIDY_IDLE);
    if (!passageIntact(el, passage)) return;
    dispatchDictation(el, 'before', 0);
    savedRangeRef.current = removePieces(passage.pieces);
    handleInput();
    dispatchDictation(el, 'after', 0);
  };

  const swapDictated = (
    run: readonly DictatedPassage[],
    text: string
  ): DictatedPassage | null => {
    const el = editorRef.current;
    if (!el || disabled || run.length === 0) return null;
    if (!run.every((passage) => passageIntact(el, passage))) return null;
    const pieces = run.flatMap((passage) => passage.pieces);
    const before = run.map((passage) => passage.text).join('');
    const next = buildDictatedPassage(document, text);
    const follow = caretEndsPassage(savedRangeRef.current, pieces);
    const sel = document.getSelection();
    const followSelection =
      !!sel &&
      sel.rangeCount > 0 &&
      caretEndsPassage(sel.getRangeAt(0), pieces);
    dictation?.onInsert?.(text, true);
    dispatchDictation(el, 'before', 0);
    const after = replacePieces(pieces, next);
    if (follow) savedRangeRef.current = after.cloneRange();
    if (followSelection && sel) {
      sel.removeAllRanges();
      sel.addRange(after);
    }
    const at = dictatedRef.current.indexOf(run[0]);
    const rest = dictatedRef.current.filter((p) => !run.includes(p));
    rest.splice(at < 0 ? rest.length : at, 0, next);
    dictatedRef.current = rest;
    handleInput();
    dispatchDictation(
      el,
      'after',
      Math.max(0, [...text].length - [...before].length)
    );
    return next;
  };

  const reviseDictated = (previous: string, next: string) => {
    const at = dictatedRef.current.map((p) => p.text).lastIndexOf(previous);
    if (at < 0 || !next) return;
    swapDictated([dictatedRef.current[at]], next);
  };

  const dictationTextBefore = (): string => {
    const range = insertionRange(false);
    const el = editorRef.current;
    if (!range || !el) return '';
    const startEl =
      range.startContainer instanceof Element
        ? range.startContainer
        : range.startContainer.parentElement;
    const block = startEl?.closest(BLOCK_SELECTOR);
    const before = document.createRange();
    before.selectNodeContents(block && el.contains(block) ? block : el);
    before.setEnd(range.startContainer, range.startOffset);
    return before.toString();
  };

  const dictationController = useDictation({
    enabled: dictation !== undefined && !disabled,
    languages: dictation?.languages ?? ENGLISH_ONLY,
    onCommit: insertDictated,
    onUndo: undoDictated,
    onRevise: reviseDictated,
    textBefore: dictationTextBefore,
    paid: dictation?.paid,
  });
  const dictationInterim = dictation ? dictationController.interim : '';
  const hearingWords = dictationInterim !== '';
  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!hearingWords || !el) return;
    const below = el.scrollHeight - el.clientHeight - el.scrollTop;
    if (below > 0 && below <= INTERIM_ROOM_PX) el.scrollTop = el.scrollHeight;
  }, [hearingWords]);
  const paidSettings = useSpeechToTextSettings(
    disabled ? undefined : dictation?.paid?.assignmentId
  );
  const tidyOffered =
    dictation?.paid !== undefined &&
    paidSettings.tidyUp &&
    !tidyOff &&
    !disabled &&
    dictationController.supported;
  const showTidyButton =
    tidyOffered && hasDictated && dictationController.status === 'idle';

  const tidyPassage = async () => {
    const el = editorRef.current;
    const paid = dictation?.paid;
    if (!el || !paid || disabled) return;
    const run = latestDictatedRun(el, dictatedRef.current, TIDY_MAX_CHARS);
    const before = run.map((passage) => passage.text).join('');
    const lead = /^\s*/.exec(before)?.[0] ?? '';
    const spoken = before.trim();
    if (!spoken) {
      setHasDictated(false);
      return;
    }
    setTidy({ kind: 'loading' });
    try {
      const response = await callTidyDictation({
        assignmentId: paid.assignmentId,
        text: spoken,
        language: dictationController.language,
      });
      if ('fallback' in response) {
        if (response.fallback === 'error') {
          setTidy({ kind: 'failed' });
          return;
        }
        markTidyUpOff();
        setTidyOff(true);
        setTidy(TIDY_IDLE);
        return;
      }
      const tidied = response.text.trim();
      setTidy(
        !tidied || tidied === spoken
          ? { kind: 'same' }
          : { kind: 'preview', run, before: spoken, after: lead + tidied }
      );
    } catch (err) {
      logError('WrittenResponseEditor.tidyUp', err);
      setTidy({ kind: 'failed' });
    }
  };

  const acceptTidied = () => {
    if (tidy.kind !== 'preview') return;
    const original = tidy.run.map((passage) => passage.text).join('');
    const passage = swapDictated(tidy.run, tidy.after);
    setTidy(passage ? { kind: 'done', passage, original } : TIDY_IDLE);
  };

  const undoTidied = () => {
    if (tidy.kind !== 'done') return;
    swapDictated([tidy.passage], tidy.original);
    setTidy(TIDY_IDLE);
  };

  useImperativeHandle(ref, () => ({
    insertQuote: (quote) => {
      if (!quote.text) return;
      placeNodes(buildQuoteNodes(document, quote));
    },
    appendResponse: (html) => {
      const el = editorRef.current;
      if (!el || disabled) return;
      const template = document.createElement('template');
      template.innerHTML = sanitizeQuizResponse(html, { headingsAndIndent });
      if (!template.content.textContent?.trim()) return;
      if (!el.textContent?.trim()) el.replaceChildren();
      el.append(template.content);
      normalizeEditorBlocks(el, { wrapTag: 'p' });
      lockMathChips(el);
      void drawMathChips(el);
      el.focus();
      const caret = document.createRange();
      caret.selectNodeContents(el);
      caret.collapse(false);
      const sel = document.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(caret);
      savedRangeRef.current = caret.cloneRange();
      handleInput();
    },
  }));

  const openEquation = (chip: HTMLElement | null) => {
    if (disabled) return;
    editingChipRef.current = chip;
    setMathDraft({
      editing: chip !== null,
      latex: chip?.getAttribute(MATH_ATTR) ?? '',
      plain: chip?.getAttribute(MATH_PLAIN_ATTR) ?? chip?.textContent ?? '',
    });
  };

  const commitEquation = () => {
    const draft = mathDraft;
    const editing = editingChipRef.current;
    editingChipRef.current = null;
    setMathDraft(null);
    const el = editorRef.current;
    if (!draft || !el) return;
    const plain = draft.plain.trim();
    if (editing && el.contains(editing)) {
      if (plain) {
        editing.setAttribute(MATH_ATTR, draft.latex);
        editing.removeAttribute(MATH_PLAIN_ATTR);
        editing.textContent = plain;
      } else {
        editing.remove();
      }
      handleInput();
      void drawMathChips(el);
      return;
    }
    if (!plain) return;
    const chip = document.createElement('span');
    chip.setAttribute(MATH_ATTR, draft.latex);
    chip.setAttribute('contenteditable', 'false');
    chip.textContent = plain;
    placeNodes([chip, document.createTextNode(' ')]);
    void drawMathChips(el);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (blockClipboard) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    if (allowInsert && !allowInsert(text, 'paste')) return;
    document.execCommand('insertText', false, text);
  };

  const handleClipboardCopyCut = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (blockClipboard) {
      e.preventDefault();
      return;
    }
    onCopyText?.(document.getSelection()?.toString() ?? '');
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const inside = draggingInsideRef.current;
    draggingInsideRef.current = false;
    if (blockClipboard) {
      e.preventDefault();
      return;
    }
    if (!allowInsert) return;
    const text = e.dataTransfer.getData('text/plain');
    if (!allowInsert(text, inside ? 'drag-inside' : 'drop')) e.preventDefault();
  };

  const exec = (command: string) => {
    if (disabled) return;
    editorRef.current?.focus();
    document.execCommand(command);
    handleInput();
  };

  const applyBlockOp = (op: WritingBlockOp) => {
    if (disabled || !editorRef.current) return;
    editorRef.current.focus();
    applyWritingBlockOp(editorRef.current, op);
    handleInput();
  };

  const handleListToggle = (listTag: 'ul' | 'ol') => {
    if (headingsAndIndent) {
      applyBlockOp({ type: 'toggle', kind: listTag });
      return;
    }
    if (disabled || !editorRef.current) return;
    editorRef.current.focus();
    ensureTopLevelBlocks(editorRef.current, { wrapTag: 'p' });
    toggleList(editorRef.current, listTag, 'p');
    handleInput();
  };

  const limit = { minWords, maxWords, enforceWordLimit };
  const limitTone = wordLimitStatus(wordCount, limit).tone;
  const outsideRange = limitTone !== 'ok';

  return (
    <div className="flex flex-col gap-2 w-full" ref={containerRef}>
      <div
        className={`flex flex-wrap items-center gap-1 px-2 py-1.5 border rounded-t-2xl [&:has(+[data-answer-box])]:-mb-2 ${
          light
            ? 'bg-slate-50 border-slate-200'
            : 'bg-slate-800 border-slate-700'
        }`}
      >
        <ToolbarButton
          label="Bold"
          tourKey="bold"
          onClick={() => exec('bold')}
          disabled={disabled}
          light={light}
        >
          <Bold className="w-4 h-4" />
        </ToolbarButton>
        <ToolbarButton
          label="Italic"
          tourKey="italic"
          onClick={() => exec('italic')}
          disabled={disabled}
          light={light}
        >
          <Italic className="w-4 h-4" />
        </ToolbarButton>
        <ToolbarButton
          label="Underline"
          tourKey="underline"
          onClick={() => exec('underline')}
          disabled={disabled}
          light={light}
        >
          <Underline className="w-4 h-4" />
        </ToolbarButton>
        <div
          className={`w-px h-5 mx-1 ${light ? 'bg-slate-200' : 'bg-slate-700'}`}
        />
        {headingsAndIndent && (
          <>
            <ToolbarButton
              label="Heading"
              tourKey="heading"
              onClick={() => applyBlockOp({ type: 'toggle', kind: 'h2' })}
              disabled={disabled}
              light={light}
            >
              <Heading1 className="w-4 h-4" />
            </ToolbarButton>
            <ToolbarButton
              label="Subheading"
              tourKey="subheading"
              onClick={() => applyBlockOp({ type: 'toggle', kind: 'h3' })}
              disabled={disabled}
              light={light}
            >
              <Heading2 className="w-4 h-4" />
            </ToolbarButton>
            <div
              className={`w-px h-5 mx-1 ${light ? 'bg-slate-200' : 'bg-slate-700'}`}
            />
          </>
        )}
        <ToolbarButton
          label="Bulleted list"
          tourKey="bullets"
          onClick={() => handleListToggle('ul')}
          disabled={disabled}
          light={light}
        >
          <List className="w-4 h-4" />
        </ToolbarButton>
        <ToolbarButton
          label="Numbered list"
          tourKey="numbers"
          onClick={() => handleListToggle('ol')}
          disabled={disabled}
          light={light}
        >
          <ListOrdered className="w-4 h-4" />
        </ToolbarButton>
        {headingsAndIndent && (
          <>
            <ToolbarButton
              label="Decrease indent"
              tourKey="outdent"
              onClick={() => applyBlockOp({ type: 'indent', by: -1 })}
              disabled={disabled}
              light={light}
            >
              <IndentDecrease className="w-4 h-4" />
            </ToolbarButton>
            <ToolbarButton
              label="Increase indent"
              tourKey="indent"
              onClick={() => applyBlockOp({ type: 'indent', by: 1 })}
              disabled={disabled}
              light={light}
            >
              <IndentIncrease className="w-4 h-4" />
            </ToolbarButton>
          </>
        )}
        {mathEnabled && (
          <>
            <div
              className={`w-px h-5 mx-1 ${light ? 'bg-slate-200' : 'bg-slate-700'}`}
            />
            <ToolbarButton
              label="Insert equation"
              tourKey="equation"
              onClick={() => openEquation(null)}
              disabled={disabled}
              light={light}
            >
              <Sigma className="w-4 h-4" />
            </ToolbarButton>
          </>
        )}
        {dictation && dictationController.supported && (
          <>
            <div
              className={`w-px h-5 mx-1 ${light ? 'bg-slate-200' : 'bg-slate-700'}`}
            />
            <DictateButton
              controller={dictationController}
              light={light}
              disabled={disabled}
            />
            {showTidyButton && (
              <TidyUpButton
                onClick={() => void tidyPassage()}
                busy={tidy.kind === 'loading'}
                light={light}
                disabled={disabled}
              />
            )}
          </>
        )}
        <span
          className={`ml-auto text-xs font-mono px-2 py-0.5 rounded ${
            outsideRange
              ? light
                ? 'bg-amber-100 text-amber-700'
                : 'bg-amber-500/20 text-amber-300'
              : light
                ? 'text-slate-500'
                : 'text-slate-300'
          }`}
        >
          {wordCounterLabel(wordCount, limit)}
        </span>
      </div>

      {mathDraft && (
        <div
          className={`flex flex-col gap-2 p-2 border rounded-xl ${
            light
              ? 'bg-slate-50 border-slate-200'
              : 'bg-slate-800 border-slate-700'
          }`}
        >
          <React.Suspense fallback={null}>
            <MathAnswerField
              value={mathDraft.plain}
              initialLatex={mathDraft.latex || undefined}
              autoFocus
              ariaLabel="Equation"
              className={
                light
                  ? 'bg-white border-slate-300 text-slate-900'
                  : 'bg-slate-900 border-slate-700 text-white'
              }
              onChange={(plain, latex) =>
                setMathDraft((d) => (d ? { ...d, plain, latex } : d))
              }
              onEnter={commitEquation}
            />
          </React.Suspense>
          <div className="flex justify-center gap-2">
            <button
              {...tourAttr('student.quiz.equation-cancel')}
              type="button"
              onClick={() => {
                editingChipRef.current = null;
                setMathDraft(null);
              }}
              className={`px-4 py-2 rounded-lg text-sm font-bold ${
                light
                  ? 'text-slate-600 hover:bg-slate-100'
                  : 'text-slate-300 hover:bg-slate-700'
              }`}
            >
              Cancel
            </button>
            <Button
              {...tourAttr('student.quiz.equation-insert')}
              type="button"
              onClick={commitEquation}
              textCase="sentence"
            >
              {mathDraft.editing ? 'Update' : 'Insert'}
            </Button>
          </div>
        </div>
      )}

      {tidyOffered && tidy.kind === 'preview' && (
        <TidyUpPreview
          before={tidy.before}
          after={tidy.after.trim()}
          onUse={acceptTidied}
          onKeep={() => setTidy(TIDY_IDLE)}
          light={light}
        />
      )}
      {tidyOffered && tidy.kind === 'done' && (
        <TidyUpNotice
          message={t('dictate.tidyDone', 'Tidied up.')}
          onUndo={undoTidied}
          light={light}
        />
      )}
      {tidyOffered && tidy.kind === 'same' && (
        <TidyUpNotice
          message={t('dictate.tidyNoChange', 'Nothing to tidy up.')}
          light={light}
        />
      )}
      {tidyOffered && tidy.kind === 'failed' && (
        <TidyUpNotice
          message={t('dictate.tidyFailed', "Couldn't tidy up. Try again.")}
          light={light}
        />
      )}

      <div className="relative" data-answer-box>
        <div
          {...tourAttr('student.quiz.written-answer')}
          ref={editorRef}
          role="textbox"
          aria-multiline="true"
          aria-label="Your response"
          aria-placeholder={placeholder}
          aria-disabled={disabled ? 'true' : 'false'}
          tabIndex={disabled ? -1 : 0}
          contentEditable={!disabled}
          suppressContentEditableWarning
          onFocus={
            headingsAndIndent
              ? () =>
                  document.execCommand('defaultParagraphSeparator', false, 'p')
              : undefined
          }
          onInput={handleInput}
          onKeyDown={history ? handleHistoryKey : undefined}
          onCompositionStart={() => history?.startComposition()}
          onCompositionEnd={() => history?.endComposition()}
          onBlur={() => history?.endComposition()}
          onClick={(e) => {
            if (!mathEnabled || !(e.target instanceof Element)) return;
            const chip = e.target.closest<HTMLElement>(`span[${MATH_ATTR}]`);
            if (chip && editorRef.current?.contains(chip)) openEquation(chip);
          }}
          onPaste={handlePaste}
          onCopy={handleClipboardCopyCut}
          onCut={handleClipboardCopyCut}
          onDrop={handleDrop}
          onDragStart={() => {
            draggingInsideRef.current = true;
          }}
          onDragEnd={() => {
            draggingInsideRef.current = false;
          }}
          onContextMenu={
            blockContextMenu ? (e) => e.preventDefault() : undefined
          }
          spellCheck={spellCheck}
          className={`rich-text-content ${headingsAndIndent ? 'student-writing ' : ''}w-full px-5 py-4 border-2 border-t-0 ${
            light ? 'bg-white' : 'bg-slate-800'
          } ${
            disabled && !dimWhenDisabled
              ? 'border-slate-200 text-slate-800 cursor-default'
              : disabled
                ? light
                  ? 'border-slate-200 text-slate-400 cursor-not-allowed'
                  : 'border-slate-700 text-slate-400 cursor-not-allowed'
                : light
                  ? 'border-slate-300 text-slate-900 focus:outline-hidden focus:border-brand-blue-light focus-visible:ring-2 focus-visible:ring-brand-blue-light'
                  : 'border-slate-700 text-white focus:outline-hidden focus:border-brand-blue-lighter focus-visible:ring-2 focus-visible:ring-brand-blue-lighter'
          } rounded-b-2xl text-base leading-relaxed overflow-y-auto [&_[data-math]]:inline-block [&_[data-math]]:px-1.5 [&_[data-math]]:mx-0.5 [&_[data-math]]:rounded [&_[data-math]]:align-middle [&_[data-math]]:cursor-pointer ${
            light
              ? '[&_[data-math]]:bg-slate-100 [&_[data-math]]:text-slate-900'
              : '[&_[data-math]]:bg-slate-700 [&_[data-math]]:text-white'
          }`}
          style={{
            wordBreak: 'break-word',
            height: `${heightPx}px`,
            minHeight: `${minHeight}px`,
            paddingBottom: hearingWords ? INTERIM_ROOM_PX : undefined,
          }}
        />
        {isEmpty && placeholder && (
          <div
            className={`absolute inset-0 px-5 py-4 text-base pointer-events-none select-none ${light ? 'text-slate-500' : 'text-slate-300'}`}
            aria-hidden
          >
            {placeholder}
          </div>
        )}
        {hearingWords && (
          <div className="pointer-events-none absolute inset-x-0.5 bottom-0.5 top-0 flex flex-col justify-end">
            <p
              data-testid="dictation-interim"
              aria-live="polite"
              className={`sticky bottom-0 rounded-b-[14px] py-3 pl-5 pr-12 text-sm italic ${light ? 'bg-white text-slate-600' : 'bg-slate-800 text-slate-300'}`}
            >
              {dictationInterim}
            </p>
          </div>
        )}
        {!disabled && (
          <button
            {...tourAttr('student.quiz.written-resize')}
            type="button"
            aria-label="Drag to resize response area (or use up and down arrow keys)"
            title="Drag to resize"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={handleHandleKeyDown}
            className={`absolute bottom-1.5 right-2 flex items-center justify-center w-7 h-5 rounded cursor-ns-resize touch-none focus-visible:outline-hidden focus-visible:ring-2 ${
              light
                ? 'text-slate-400 hover:text-slate-600 hover:bg-slate-100 focus-visible:ring-brand-blue-light'
                : 'text-slate-500 hover:text-slate-300 hover:bg-slate-700/70 focus-visible:ring-brand-blue-lighter'
            }`}
          >
            <GripHorizontal className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

const ToolbarButton: React.FC<{
  label: string;
  tourKey: string;
  onClick: () => void;
  disabled?: boolean;
  light?: boolean;
  children: React.ReactNode;
}> = ({ label, tourKey, onClick, disabled, light = false, children }) => (
  <button
    {...tourFieldAttr('student.quiz.written-format', 'quiz-student', tourKey)}
    type="button"
    aria-label={label}
    title={label}
    disabled={disabled}
    onMouseDown={(e) => {
      e.preventDefault();
    }}
    onClick={onClick}
    className={`p-1.5 rounded focus-visible:outline-hidden focus-visible:ring-2 disabled:opacity-40 disabled:cursor-not-allowed transition-colors ${
      light
        ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-brand-blue-light'
        : 'text-slate-300 hover:bg-slate-700 hover:text-white focus-visible:ring-brand-blue-lighter'
    }`}
  >
    {children}
  </button>
);

export const WrittenResponseEditor: React.FC<WrittenResponseEditorProps> = (
  props
) => {
  return <WrittenResponseEditorInner key={props.questionKey} {...props} />;
};

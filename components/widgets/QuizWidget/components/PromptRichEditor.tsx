import React, {
  useContext,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Bold, Italic, List, ListOrdered, Underline } from 'lucide-react';
import { ensureTopLevelBlocks } from '@/utils/contentEditableBlocks';
import { toggleList } from '@/utils/contentEditableLists';
import { installDragSelectEnhancer } from '@/utils/contentEditableDragSelect';
import { AuthContext } from '@/context/AuthContextValue';
import {
  collapseRestoredMark,
  endRedoneItalic,
  fillPromptEditor,
  italicizeTypedMark,
  readPromptEditor,
  restoreMarkBefore,
} from '@/utils/promptEditorDom';
import { splitPastedParagraphs } from '@/utils/quizPassage';
import { type TourAnchorAttrs, tourTypeAttr } from '@/config/tourAnchors';
import type { SharedEditorTourType } from './stimulusTourType';

export interface PromptRichEditorHandle {
  insertText: (text: string, spaceBefore?: boolean) => void;
}

type Tool = 'bold' | 'italic' | 'underline' | 'ul' | 'ol';

interface PromptRichEditorProps {
  value: string;
  onChange: (text: string) => void;
  onBlur?: () => void;
  readOnly?: boolean;
  placeholder?: string;
  anchor: TourAnchorAttrs;
  ref?: React.Ref<PromptRichEditorHandle>;
  tourWidgetType?: SharedEditorTourType;
  ariaLabel?: string;
  toolbarEnd?: React.ReactElement[];
  footer?: React.ReactNode;
  inlineOnly?: boolean;
  onPasteParagraphs?: (paragraphs: string[]) => void;
}

function splitAround(
  editor: HTMLElement,
  range: Range | null,
  paragraphs: readonly string[]
): string[] {
  const half = (side: 'before' | 'after') => {
    const part = editor.ownerDocument.createRange();
    part.selectNodeContents(editor);
    if (range && side === 'before') {
      part.setEnd(range.startContainer, range.startOffset);
    } else if (range) {
      part.setStart(range.endContainer, range.endOffset);
    } else if (side === 'after') {
      part.collapse(false);
    }
    const box = editor.ownerDocument.createElement('div');
    box.appendChild(part.cloneContents());
    return box;
  };
  const join = (side: 'before' | 'after', text: string) => {
    const box = half(side);
    const blocks = box.querySelectorAll('p, div, li');
    const host = blocks[side === 'before' ? blocks.length - 1 : 0] ?? box;
    if (side === 'before') host.append(text);
    else host.prepend(text);
    return readPromptEditor(box);
  };
  const last = paragraphs.length - 1;
  return paragraphs.map((text, i) =>
    i === 0 ? join('before', text) : i === last ? join('after', text) : text
  );
}

function selectionIn(editor: HTMLElement): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  return editor.contains(range.commonAncestorContainer) ? range : null;
}

function activeTools(editor: HTMLElement): Set<Tool> {
  const on = new Set<Tool>();
  const range = selectionIn(editor);
  if (!range) return on;
  for (const cmd of ['bold', 'italic', 'underline'] as const) {
    if (document.queryCommandState(cmd)) on.add(cmd);
  }
  const start =
    range.startContainer instanceof Element
      ? range.startContainer
      : range.startContainer.parentElement;
  const list = start?.closest('ul, ol');
  if (list && editor.contains(list))
    on.add(list.tagName === 'UL' ? 'ul' : 'ol');
  return on;
}

const TOOLS: {
  id: Tool;
  label: string;
  icon: React.ElementType;
  anchor: Record<SharedEditorTourType, TourAnchorAttrs>;
}[] = [
  {
    id: 'bold',
    label: 'Bold',
    icon: Bold,
    anchor: {
      quiz: tourTypeAttr('quiz-editor.prompt-bold', 'quiz'),
      writing: tourTypeAttr('quiz-editor.prompt-bold', 'writing'),
    },
  },
  {
    id: 'italic',
    label: 'Italic',
    icon: Italic,
    anchor: {
      quiz: tourTypeAttr('quiz-editor.prompt-italic', 'quiz'),
      writing: tourTypeAttr('quiz-editor.prompt-italic', 'writing'),
    },
  },
  {
    id: 'underline',
    label: 'Underline',
    icon: Underline,
    anchor: {
      quiz: tourTypeAttr('quiz-editor.prompt-underline', 'quiz'),
      writing: tourTypeAttr('quiz-editor.prompt-underline', 'writing'),
    },
  },
  {
    id: 'ul',
    label: 'Bulleted list',
    icon: List,
    anchor: {
      quiz: tourTypeAttr('quiz-editor.prompt-bullets', 'quiz'),
      writing: tourTypeAttr('quiz-editor.prompt-bullets', 'writing'),
    },
  },
  {
    id: 'ol',
    label: 'Numbered list',
    icon: ListOrdered,
    anchor: {
      quiz: tourTypeAttr('quiz-editor.prompt-numbers', 'quiz'),
      writing: tourTypeAttr('quiz-editor.prompt-numbers', 'writing'),
    },
  },
];

export const PromptRichEditor: React.FC<PromptRichEditorProps> = ({
  value,
  onChange,
  onBlur,
  readOnly = false,
  placeholder,
  anchor,
  ref,
  tourWidgetType = 'quiz',
  ariaLabel = 'Question prompt',
  toolbarEnd,
  footer,
  inlineOnly = false,
  onPasteParagraphs,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const renderedRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const italicRef = useRef<string | null>(null);
  const pendingItalicRef = useRef<string | null>(null);
  const restoringRef = useRef(false);
  const liveItalic =
    useContext(AuthContext)?.canAccessFeature('prompt-live-italic') ?? false;
  const [active, setActive] = useState<Set<Tool>>(() => new Set());

  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor || value === renderedRef.current) return;
    fillPromptEditor(editor, value);
    pendingItalicRef.current = null;
    renderedRef.current = value;
  }, [value]);

  useEffect(() => {
    if (!editorRef.current) return undefined;
    return installDragSelectEnhancer(editorRef.current);
  }, []);

  useEffect(() => {
    const onSelection = () => {
      const editor = editorRef.current;
      if (!editor) return;
      const range = selectionIn(editor);
      if (range) savedRangeRef.current = range.cloneRange();
      setActive(activeTools(editor));
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, []);

  const emit = () => {
    const editor = editorRef.current;
    if (!editor || readOnly) return;
    ensureTopLevelBlocks(editor, { wrapTag: 'p' });
    const text = readPromptEditor(editor);
    if (text === renderedRef.current) return;
    renderedRef.current = text;
    onChange(text);
  };

  const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
    const editor = editorRef.current;
    const { inputType, data, isComposing } = e.nativeEvent as InputEvent;
    pendingItalicRef.current = null;
    const convertible =
      liveItalic && !readOnly && !isComposing && !restoringRef.current;
    if (editor && convertible) {
      if (inputType === 'insertText' && data === '*') {
        const inner = italicizeTypedMark(editor);
        if (inner !== null) {
          italicRef.current = inner;
          pendingItalicRef.current = inner;
        }
      }
      if (inputType === 'historyUndo') collapseRestoredMark(editor);
      if (inputType === 'historyRedo' && italicRef.current !== null) {
        endRedoneItalic(editor, italicRef.current);
        pendingItalicRef.current = italicRef.current;
      }
    }
    emit();
  };

  const handleBeforeInput = useEffectEvent((e: InputEvent) => {
    const editor = editorRef.current;
    const inner = pendingItalicRef.current;
    if (!editor || inner === null || e.isComposing) return;
    if (e.inputType !== 'insertText' || !e.data) return;
    pendingItalicRef.current = null;
    restoringRef.current = true;
    try {
      if (restoreMarkBefore(editor, inner, e.data)) e.preventDefault();
    } finally {
      restoringRef.current = false;
    }
  });

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return undefined;
    const listener = (e: InputEvent) => handleBeforeInput(e);
    editor.addEventListener('beforeinput', listener);
    return () => editor.removeEventListener('beforeinput', listener);
  }, []);

  const run = (tool: Tool) => {
    const editor = editorRef.current;
    if (!editor || readOnly) return;
    editor.focus();
    pendingItalicRef.current = null;
    if (tool === 'ul' || tool === 'ol') {
      ensureTopLevelBlocks(editor, { wrapTag: 'p' });
      toggleList(editor, tool, 'p');
    } else {
      document.execCommand(tool);
    }
    emit();
    setActive(activeTools(editor));
  };

  useImperativeHandle(ref, () => ({
    insertText: (text, spaceBefore = false) => {
      const editor = editorRef.current;
      if (!editor || readOnly) return;
      editor.focus();
      const sel = window.getSelection();
      let range = savedRangeRef.current;
      if (!range || !editor.contains(range.commonAncestorContainer)) {
        range = document.createRange();
        range.selectNodeContents(editor.lastElementChild ?? editor);
        range.collapse(false);
      }
      sel?.removeAllRanges();
      sel?.addRange(range);
      const before =
        range.startContainer.nodeType === Node.TEXT_NODE
          ? (range.startContainer.textContent ?? '').slice(0, range.startOffset)
          : '';
      const pad = spaceBefore && before && !/\s$/.test(before) ? ' ' : '';
      document.execCommand('insertText', false, `${pad}${text}`);
      emit();
    },
  }));

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (readOnly) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    const paragraphs = onPasteParagraphs ? splitPastedParagraphs(text) : [];
    const editor = editorRef.current;
    if (onPasteParagraphs && editor && paragraphs.length > 1) {
      const split = splitAround(editor, selectionIn(editor), paragraphs);
      renderedRef.current = null;
      onPasteParagraphs(split);
      return;
    }
    document.execCommand(
      'insertText',
      false,
      onPasteParagraphs ? (paragraphs[0] ?? text) : text
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const key = e.key.toLowerCase();
    const tool =
      key === 'b'
        ? 'bold'
        : key === 'i'
          ? 'italic'
          : key === 'u'
            ? 'underline'
            : null;
    if (!tool) return;
    e.preventDefault();
    run(tool);
  };

  return (
    <div className="group/prompt rounded-lg border border-slate-300 bg-white focus-within:border-brand-blue-primary focus-within:ring-2 focus-within:ring-brand-blue-primary/40">
      <div
        role="toolbar"
        aria-label="Prompt formatting"
        className={`${inlineOnly ? 'hidden group-focus-within/prompt:flex' : 'flex'} flex-wrap items-center gap-0.5 border-b border-slate-200 px-1.5 py-0.5`}
      >
        {(inlineOnly ? TOOLS.slice(0, 3) : TOOLS).map((tool, i) => {
          const Icon = tool.icon;
          const on = active.has(tool.id);
          return (
            <React.Fragment key={tool.id}>
              {i === 3 && (
                <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden />
              )}
              <button
                type="button"
                aria-label={tool.label}
                aria-pressed={on}
                title={tool.label}
                disabled={readOnly}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => run(tool.id)}
                className={`rounded p-1 transition-colors disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-brand-blue-primary ${
                  on
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                }`}
                {...tool.anchor[tourWidgetType]}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />
              </button>
            </React.Fragment>
          );
        })}
        {toolbarEnd?.map((control) => (
          <React.Fragment key={control.key}>
            <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden />
            {control}
          </React.Fragment>
        ))}
      </div>
      <div className="relative">
        <div
          ref={editorRef}
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          aria-placeholder={placeholder}
          aria-readonly={readOnly}
          contentEditable={!readOnly}
          suppressContentEditableWarning
          onInput={handleInput}
          onBlur={onBlur}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          onFocus={() =>
            document.execCommand('defaultParagraphSeparator', false, 'p')
          }
          className={`rich-text-content ${inlineOnly ? 'min-h-[2.5rem]' : 'min-h-[4.75rem]'} max-h-[60vh] resize-y overflow-y-auto whitespace-pre-wrap wrap-break-word px-3 py-2 text-sm text-slate-900 focus:outline-hidden`}
          {...anchor}
        />
        {value === '' && placeholder && (
          <div
            aria-hidden
            className="pointer-events-none absolute left-3 top-2 select-none text-sm text-slate-500"
          >
            {placeholder}
          </div>
        )}
      </div>
      {footer && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-slate-200 px-3 py-1.5">
          {footer}
        </div>
      )}
    </div>
  );
};

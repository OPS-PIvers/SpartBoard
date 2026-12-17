import React, { useRef, useEffect, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  useDashboardActions,
  useGlobalStyle,
  useIsActiveBoardReadOnly,
  useIsWidgetSelected,
} from '@/context/dashboardCanvasStore';
import { WidgetData, TextConfig } from '@/types';
import { STICKY_NOTE_COLORS } from '@/config/colors';
import { resolveTextPresetMultiplier } from '@/config/widgetAppearance';
import { sanitizeHtml } from '@/utils/security';
import { getFontClass } from '@/utils/styles';
import { useDialog } from '@/context/useDialog';
import { Z_INDEX } from '@/config/zIndex';
import { useSettingsDrawerEnabled } from '@/hooks/useSettingsDrawerEnabled';

import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { FormattingToolbar } from './FormattingToolbar';
import { PLACEHOLDER_TEXT } from './constants';
import {
  ensureTopLevelBlocks,
  needsBlockNormalization,
  normalizeEditorBlocks,
} from '@/utils/contentEditableBlocks';
import { toggleList } from '@/utils/contentEditableLists';
import { installDragSelectEnhancer } from '@/utils/contentEditableDragSelect';
import { LazyLinkDialog } from '@/components/common/links/LazyLinkDialog';
import { useLinksEnabled } from '@/components/common/links/useLinksEnabled';
import { targetFromAnchor } from '@/components/common/links/linkTargets';
import {
  readNoteLinkSpot,
  unwrapNoteLink,
  writeNoteLink,
  type NoteLinkSpot,
} from '@/components/common/links/noteLinks';
import { useOpenLinkTarget } from '@/components/common/links/useOpenLinkTarget';

/** Gap (px) between the toolbar and the widget edge. */
const TOOLBAR_GAP = 8;
/** Minimum space above the widget (px) needed to show the toolbar above it.
 *  Roughly toolbar height (~36px) + gap. When less space is available the
 *  toolbar flips below the widget instead. */
const TOOLBAR_FLIP_THRESHOLD = 50;

const endOfEditor = (editor: HTMLElement): Range => {
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  return range;
};

export const TextWidget: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { updateWidget, setSelectedWidgetId } = useDashboardActions();
  const isSelected = useIsWidgetSelected(widget.id);
  const isActiveBoardReadOnly = useIsActiveBoardReadOnly();
  const globalStyle = useGlobalStyle();
  // Drawer users set note color and vertical alignment in the Style tab (D27).
  const drawerOwnsNoteStyle = useSettingsDrawerEnabled();
  const { showPrompt } = useDialog();
  const linksOn = useLinksEnabled();
  const openLink = useOpenLinkTarget();
  const [linkSpot, setLinkSpot] = useState<NoteLinkSpot | null>(null);
  const config = widget.config as TextConfig;
  const {
    content = '',
    bgColor = STICKY_NOTE_COLORS.yellow,
    fontSize = 18,
    fontFamily = 'global',
    fontColor = '#334155',
    verticalAlign = 'center',
    textSizePreset,
  } = config;

  const resolvedFontSize = Math.round(
    fontSize * resolveTextPresetMultiplier(textSizePreset, 1)
  );

  const fontClass = getFontClass(fontFamily, globalStyle.fontFamily);

  const editorRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const toolbarPortalRef = useRef<HTMLDivElement>(null);
  const isEditingRef = useRef(false);
  const lastExternalContent = useRef(content);
  const didInit = useRef(false);
  // When true, handleInput skips saving — used by toolbar font-size operations
  // that mutate the DOM in multiple steps (execCommand + span replacement).
  const suppressInputRef = useRef(false);
  const [toolbarPos, setToolbarPos] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

  // Track container position so the portal toolbar can be placed above the widget.
  // Uses a lightweight RAF loop while selected to stay in sync during drag/resize.
  // Also broadcasts a `widget-toolbar-reservation` event so the containing
  // DraggableWindow can place its own tool menu on the opposite side instead
  // of overlapping on top of the formatting toolbar.
  useEffect(() => {
    if (!isSelected || !containerRef.current) {
      return;
    }
    const widgetId = widget.id;
    let rafId = 0;
    let prevTop = NaN;
    let prevLeft = NaN;
    let prevWidth = NaN;
    let prevHeight = NaN;
    let prevSide: 'above' | 'below' | null = null;
    let prevToolbarH = NaN;
    const tick = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect) {
        const top = Math.round(rect.top);
        const left = Math.round(rect.left);
        const width = Math.round(rect.width);
        const height = Math.round(rect.height);
        if (
          top !== prevTop ||
          left !== prevLeft ||
          width !== prevWidth ||
          height !== prevHeight
        ) {
          prevTop = top;
          prevLeft = left;
          prevWidth = width;
          prevHeight = height;
          setToolbarPos({ top, left, width, height });
        }
        const side: 'above' | 'below' =
          top > TOOLBAR_FLIP_THRESHOLD ? 'above' : 'below';
        const toolbarH = toolbarPortalRef.current?.offsetHeight ?? 0;
        if (side !== prevSide || toolbarH !== prevToolbarH) {
          prevSide = side;
          prevToolbarH = toolbarH;
          window.dispatchEvent(
            new CustomEvent('widget-toolbar-reservation', {
              detail: {
                widgetId,
                side,
                height: toolbarH,
                gap: TOOLBAR_GAP,
              },
            })
          );
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.dispatchEvent(
        new CustomEvent('widget-toolbar-reservation', {
          detail: { widgetId, side: null },
        })
      );
    };
  }, [isSelected, widget.id]);

  // On first render, set initial content. On subsequent renders, sync external
  // content changes into the DOM only when not actively editing and only when
  // the content actually changed externally (e.g. template applied). After
  // either path, normalize so every line is a block element — without that,
  // drag-selection across mixed bare-text/<div>/<br> content terminates at
  // the first paragraph boundary.
  //
  // We don't set `defaultParagraphSeparator`: it's deprecated and applies
  // document-wide (would leak into other contentEditables like the quiz
  // response editor). Chrome already defaults to <div> on Enter; if a
  // Firefox user types with <br> separators, normalization on next mount or
  // external sync corrects the structure. `normalizeEditorBlocks` is a
  // no-op when nothing needs wrapping, so it's safe to run on every sync.
  useEffect(() => {
    if (!editorRef.current) return;
    if (!didInit.current) {
      didInit.current = true;
      editorRef.current.innerHTML = content ? sanitizeHtml(content) : '';
      normalizeEditorBlocks(editorRef.current);
      return;
    }
    if (!isEditingRef.current && content !== lastExternalContent.current) {
      lastExternalContent.current = content;
      editorRef.current.innerHTML = content ? sanitizeHtml(content) : '';
      normalizeEditorBlocks(editorRef.current);
    }
  }, [content]);

  // Install the drag-select enhancer once the editor is mounted.
  // Chrome's default drag-selection inside contenteditable anchors to
  // the clicked text node and refuses to extend across block
  // boundaries — clicking the first character of paragraph 1 and
  // dragging through paragraph 3 only selects paragraph 1. The
  // enhancer overrides extension on every mousemove using
  // `caretPositionFromPoint` so the selection always reaches the
  // pointer's actual position.
  useEffect(() => {
    if (!editorRef.current) return undefined;
    return installDragSelectEnhancer(editorRef.current);
  }, []);

  const isPlaceholder = !content || content === PLACEHOLDER_TEXT;

  const handleFocus = useCallback(() => {
    isEditingRef.current = true;
    setSelectedWidgetId(widget.id);
    // Clear placeholder content when user focuses
    if (editorRef.current && isPlaceholder) {
      editorRef.current.innerHTML = '';
    }
  }, [isPlaceholder, setSelectedWidgetId, widget.id]);

  /** Normalize browser empty-editor markup (<br>, <div><br></div>) to '' */
  const readEditorContent = useCallback((): string => {
    if (!editorRef.current) return '';
    const html = editorRef.current.innerHTML;
    // Browsers leave <br> or <div><br></div> when content is fully deleted
    const stripped = html
      .replace(/<br\s*\/?>/gi, '')
      .replace(/<div>\s*<\/div>/gi, '')
      .trim();
    return stripped === '' ? '' : sanitizeHtml(html);
  }, []);

  const handleBlur = useCallback(() => {
    isEditingRef.current = false;
    const content = readEditorContent();
    // Update the ref so the useEffect doesn't re-apply the same content
    lastExternalContent.current = content;
    updateWidget(widget.id, {
      config: {
        ...config,
        content,
      },
    });
  }, [widget.id, config, updateWidget, readEditorContent]);

  const handleInput = useCallback(() => {
    // Skip save when the toolbar is performing a multi-step DOM mutation
    // (e.g. execCommand + span replacement for font-size changes).
    if (suppressInputRef.current) return;
    // Re-normalize the live editor structure so drag-selection and list
    // commands keep working as the user edits. Chrome leaves the FIRST line
    // as a bare text node and only wraps subsequent Enter-separated lines in
    // <div> blocks — that mixed `text<div>line</div>` shape collapses drag
    // selections at the paragraph boundary and makes `insertUnorderedList`/
    // `insertOrderedList` apply to only one line instead of the visible
    // paragraph the cursor sits in. The helper is a fast no-op for already-
    // uniform structures, and only moves nodes (never clones), so live Range
    // references — including the caret — survive per the DOM spec.
    if (editorRef.current && needsBlockNormalization(editorRef.current)) {
      normalizeEditorBlocks(editorRef.current);
    }
    // Save on every input for immediate persistence (debounced by DashboardContext)
    const content = readEditorContent();
    lastExternalContent.current = content;
    updateWidget(widget.id, {
      config: {
        ...config,
        content,
      },
    });
  }, [widget.id, config, updateWidget, readEditorContent]);

  /** Called by the toolbar after completing multi-step DOM operations. */
  const saveEditorContent = useCallback(() => {
    const content = readEditorContent();
    lastExternalContent.current = content;
    updateWidget(widget.id, {
      config: {
        ...config,
        content,
      },
    });
  }, [widget.id, config, updateWidget, readEditorContent]);

  const requestLink = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    setLinkSpot(
      readNoteLinkSpot(editor) ?? {
        range: endOfEditor(editor),
        anchor: null,
        text: '',
      }
    );
  }, []);

  const saveLink = (text: string, target: Parameters<typeof openLink>[0]) => {
    const editor = editorRef.current;
    if (editor) {
      if (linkSpot) writeNoteLink(editor, linkSpot, text, target);
      saveEditorContent();
    }
    setLinkSpot(null);
  };

  const removeLink = () => {
    if (linkSpot?.anchor) {
      unwrapNoteLink(linkSpot.anchor);
      saveEditorContent();
    }
    setLinkSpot(null);
  };

  // A click on a link opens it; Ctrl+K or the toolbar edits it.
  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!linksOn || !(e.target instanceof Element)) return;
    const anchor = e.target.closest('a');
    if (!anchor || !e.currentTarget.contains(anchor)) return;
    e.preventDefault();
    const target = targetFromAnchor(anchor);
    if (target) openLink(target);
  };

  const handleKeyDown = useCallback(
    async (e: React.KeyboardEvent) => {
      // Control+K for hyperlinking
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        if (linksOn) {
          requestLink();
          return;
        }
        const url = await showPrompt('Enter the URL for the link:', {
          placeholder: 'https://example.com',
        });
        if (url) {
          document.execCommand('styleWithCSS', false, 'true');
          document.execCommand('createLink', false, url);
          // Trigger input to save changes
          handleInput();
        }
        return;
      }

      // Ctrl/Cmd+Shift+8 → bulleted list, Ctrl/Cmd+Shift+7 → numbered list.
      // Matches Google Docs / Word conventions; pairs the toolbar's new
      // top-level Lists buttons with keyboard parity to B/I/U/K.
      //
      // Routed through our custom `toggleList` rather than
      // `execCommand('insertUnorderedList' | 'insertOrderedList')`.
      // Chrome's execCommand only formats the cursor's paragraph when
      // the selection spans multiple blocks; toggleList mutates the DOM
      // directly and handles any selection shape.
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
        const listTag: 'ul' | 'ol' | null =
          e.key === '8' || e.code === 'Digit8'
            ? 'ul'
            : e.key === '7' || e.code === 'Digit7'
              ? 'ol'
              : null;
        if (listTag && editorRef.current) {
          e.preventDefault();
          ensureTopLevelBlocks(editorRef.current);
          toggleList(editorRef.current, listTag, 'div');
          handleInput();
          return;
        }
      }
    },
    [showPrompt, handleInput, linksOn, requestLink]
  );

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div ref={containerRef} className="relative h-full w-full">
          {/* Floating formatting toolbar — rendered via portal overlapping the widget top edge */}
          {isSelected &&
            toolbarPos &&
            // allow-popover: floating formatting toolbar, not an anchored panel
            createPortal(
              <div
                ref={toolbarPortalRef}
                data-click-outside-ignore="true"
                data-widget-portal=""
                // The toolbar lives in a portal but React events still bubble
                // through the component tree to the DraggableWindow ancestor,
                // whose `handlePointerDown` calls `.focus()` on the widget
                // chrome whenever the pointerdown target isn't inside a
                // contentEditable. That focus shift pulls focus out of the
                // editor mid-click, fires `onBlur`, and drops the live
                // selection — execCommand calls (bold/italic, lists,
                // foreColor) then run against a collapsed/stale selection and
                // appear to do nothing. Stopping pointerdown propagation here
                // keeps the editor focused while the toolbar's own
                // `onMouseDown preventDefault` handlers (on the buttons)
                // still prevent the click from changing focus to the button.
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  // Position above the widget; if not enough space, show below.
                  // TOOLBAR_FLIP_THRESHOLD ≈ toolbar height (~36px) + gap (8px).
                  top:
                    toolbarPos.top > TOOLBAR_FLIP_THRESHOLD
                      ? toolbarPos.top
                      : toolbarPos.top + toolbarPos.height,
                  left: toolbarPos.left,
                  width: toolbarPos.width,
                  transform:
                    toolbarPos.top > TOOLBAR_FLIP_THRESHOLD
                      ? `translateY(calc(-100% - ${TOOLBAR_GAP}px))`
                      : `translateY(${TOOLBAR_GAP}px)`,
                  zIndex: Z_INDEX.popover,
                  pointerEvents: 'auto',
                }}
              >
                <FormattingToolbar
                  editorRef={editorRef}
                  onLinkRequest={linksOn ? requestLink : undefined}
                  configFontSize={resolvedFontSize}
                  suppressInputRef={suppressInputRef}
                  onContentChange={saveEditorContent}
                  {...(drawerOwnsNoteStyle
                    ? {}
                    : {
                        verticalAlign,
                        onVerticalAlignChange: (
                          value: TextConfig['verticalAlign']
                        ) =>
                          updateWidget(widget.id, {
                            config: {
                              ...config,
                              verticalAlign: value,
                            },
                          }),
                        bgColor,
                        onBgColorChange: (color: string) =>
                          updateWidget(widget.id, {
                            config: { ...config, bgColor: color },
                          }),
                      })}
                />
              </div>,
              document.body
            )}

          <LazyLinkDialog
            isOpen={linkSpot !== null}
            initialText={linkSpot?.text ?? ''}
            initialTarget={
              linkSpot?.anchor
                ? (targetFromAnchor(linkSpot.anchor) ?? undefined)
                : undefined
            }
            onSave={({ text, target }) => saveLink(text, target)}
            onRemove={linkSpot?.anchor ? removeLink : undefined}
            onClose={() => setLinkSpot(null)}
          />
          <div
            className={`h-full w-full ${fontClass} outline-hidden transition-colors overflow-y-auto custom-scrollbar bg-transparent relative flex flex-col`}
          >
            {/* Background color overlay */}
            <div
              className="absolute inset-0 pointer-events-none opacity-20"
              style={{ backgroundColor: bgColor }}
            />
            <div className="relative z-content flex-1 min-h-0 w-full overflow-y-auto custom-scrollbar select-text">
              <div
                className="flex min-h-full w-full flex-col"
                style={{
                  justifyContent:
                    verticalAlign === 'center'
                      ? 'center'
                      : verticalAlign === 'bottom'
                        ? 'flex-end'
                        : 'flex-start',
                }}
              >
                <div
                  ref={editorRef}
                  className={`rich-text-content ${linksOn ? 'rich-text-links' : ''} w-full outline-hidden empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400/60 empty:before:pointer-events-none`}
                  style={{
                    padding: 'min(16px, 3.5cqmin)',
                    color: fontColor,
                    fontSize: `calc(min(${resolvedFontSize}px, ${resolvedFontSize * 0.5}cqmin) * var(--widget-text-scale, 1))`,
                    lineHeight: 1.5,
                  }}
                  data-placeholder={PLACEHOLDER_TEXT}
                  // Substitute / view-only boards lock the editor so subs and
                  // viewers cannot type, paste, or delete content. The chrome
                  // is already locked by DraggableWindow, but contentEditable
                  // is a per-widget concern — `isActiveBoardReadOnly` is the
                  // single source of truth.
                  contentEditable={!isActiveBoardReadOnly}
                  suppressContentEditableWarning
                  onFocus={handleFocus}
                  onBlur={handleBlur}
                  onInput={handleInput}
                  onKeyDown={handleKeyDown}
                  onClick={handleEditorClick}
                />
              </div>
            </div>
          </div>
        </div>
      }
    />
  );
};

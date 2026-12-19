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

const TOOLBAR_GAP = 8;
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
  const suppressInputRef = useRef(false);
  const [toolbarPos, setToolbarPos] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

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

  useEffect(() => {
    if (!editorRef.current) return undefined;
    return installDragSelectEnhancer(editorRef.current);
  }, []);

  const isPlaceholder = !content || content === PLACEHOLDER_TEXT;

  const handleFocus = useCallback(() => {
    isEditingRef.current = true;
    setSelectedWidgetId(widget.id);
    if (editorRef.current && isPlaceholder) {
      editorRef.current.innerHTML = '';
    }
  }, [isPlaceholder, setSelectedWidgetId, widget.id]);

  const readEditorContent = useCallback((): string => {
    if (!editorRef.current) return '';
    const html = editorRef.current.innerHTML;
    const stripped = html
      .replace(/<br\s*\/?>/gi, '')
      .replace(/<div>\s*<\/div>/gi, '')
      .trim();
    return stripped === '' ? '' : sanitizeHtml(html);
  }, []);

  const handleBlur = useCallback(() => {
    isEditingRef.current = false;
    const content = readEditorContent();
    lastExternalContent.current = content;
    updateWidget(widget.id, {
      config: {
        ...config,
        content,
      },
    });
  }, [widget.id, config, updateWidget, readEditorContent]);

  const handleInput = useCallback(() => {
    if (suppressInputRef.current) return;
    if (editorRef.current && needsBlockNormalization(editorRef.current)) {
      normalizeEditorBlocks(editorRef.current);
    }
    const content = readEditorContent();
    lastExternalContent.current = content;
    updateWidget(widget.id, {
      config: {
        ...config,
        content,
      },
    });
  }, [widget.id, config, updateWidget, readEditorContent]);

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
          handleInput();
        }
        return;
      }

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
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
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

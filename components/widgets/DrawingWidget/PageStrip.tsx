import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { DrawableObject, DrawingPage } from '@/types';
import { getBoundingBox } from './hitTest';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';

interface PageStripProps {
  pages: DrawingPage[];
  currentPage: number;
  onSelectPage: (index: number) => void;
  onAddPage: () => void;
  onDeletePage?: (index: number) => void;
  onRenamePage: (index: number, title: string) => void;
  activePageObjects?: DrawableObject[];
  subcollectionMigrated?: boolean;
}

const MENU_WIDTH = 280;
const EDGE_GAP = 8;

const menuAnchor = (trigger: HTMLElement) => {
  const rect = trigger.getBoundingClientRect();
  return {
    bottom: window.innerHeight - rect.top + EDGE_GAP,
    left: Math.max(
      EDGE_GAP,
      Math.min(rect.left, window.innerWidth - MENU_WIDTH - EDGE_GAP)
    ),
  };
};

const pageLabel = (page: DrawingPage, index: number): string => {
  const trimmed = page.title?.trim() ?? '';
  return trimmed === '' ? `Page ${index + 1}` : trimmed;
};

export const PageStrip: React.FC<PageStripProps> = ({
  pages,
  currentPage,
  onSelectPage,
  onAddPage,
  onDeletePage,
  onRenamePage,
  activePageObjects,
  subcollectionMigrated = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ bottom: number; left: number } | null>(
    null
  );
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const [editingRowIndex, setEditingRowIndex] = useState<number>(-1);

  const close = useCallback(() => {
    setIsOpen(false);
    setAnchor(null);
    setEditingRowIndex(-1);
  }, []);

  const openAnchoredTo = (el: HTMLElement) => {
    setIsOpen(true);
    setAnchor(menuAnchor(el));
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const onScrollOrResize = () => {
      const el = triggerRef.current;
      if (!el) {
        close();
        return;
      }
      setAnchor(menuAnchor(el));
    };
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [isOpen, close]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onDocPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const popup = document.getElementById('drawing-page-popover');
      if (popup?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
    };
  }, [isOpen, close]);

  useEffect(() => {
    if (!isOpen) return undefined;
    popoverRef.current?.focus();
    return undefined;
  }, [isOpen]);

  const handlePopoverKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
    triggerRef.current?.focus();
  };

  const chipBase =
    'h-7 rounded-md flex items-center justify-center transition-colors text-slate-200 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900';

  const currentTitle = pageLabel(pages[currentPage], currentPage);

  if (pages.length > 1) {
    const isFirst = currentPage === 0;
    const isLast = currentPage === pages.length - 1;
    return (
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          {...tourTypeAttr('drawing.page-prev', 'drawing')}
          onClick={() => onSelectPage(currentPage - 1)}
          disabled={isFirst}
          title="Previous page"
          aria-label="Previous page"
          className={`${chipBase} w-7`}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          ref={triggerRef}
          type="button"
          {...tourTypeAttr('drawing.page-manage', 'drawing')}
          onClick={(e) => {
            if (isOpen) {
              close();
            } else {
              openAnchoredTo(e.currentTarget);
            }
          }}
          title="Manage pages"
          aria-label="Manage pages"
          aria-expanded={isOpen}
          className={`${chipBase} px-2 font-mono text-xs tabular-nums gap-1`}
        >
          <Layers className="w-3.5 h-3.5 opacity-70" />
          <span>
            {currentPage + 1} / {pages.length}
          </span>
        </button>
        <button
          type="button"
          {...tourTypeAttr('drawing.page-next', 'drawing')}
          onClick={() => onSelectPage(currentPage + 1)}
          disabled={isLast}
          title="Next page"
          aria-label="Next page"
          className={`${chipBase} w-7`}
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <InlineTitle
          key={`title-${pages[currentPage].id}`}
          value={currentTitle}
          onCommit={(next) => onRenamePage(currentPage, next)}
        />

        {isOpen &&
          anchor &&
          createPortal(
            <div
              id="drawing-page-popover"
              data-testid="drawing-page-popover"
              data-widget-portal=""
              role="dialog"
              aria-label="Pages"
              ref={popoverRef}
              tabIndex={-1}
              onKeyDown={handlePopoverKeyDown}
              className="fixed z-2147483600 max-h-[60vh] flex flex-col rounded-xl bg-slate-900/95 backdrop-blur-md shadow-xl border border-white/10 overflow-hidden focus:outline-hidden"
              style={{
                bottom: `${anchor.bottom}px`,
                left: `${anchor.left}px`,
                width: `${MENU_WIDTH}px`,
              }}
            >
              <div className="px-3 py-2 text-xxs uppercase tracking-widest text-slate-400 border-b border-white/10">
                Pages
              </div>
              <ul className="flex-1 overflow-y-auto py-1">
                {pages.map((page, index) => {
                  const isActive = index === currentPage;
                  const isEditing = editingRowIndex === index;
                  return (
                    <li
                      key={page.id}
                      className={`group flex items-center gap-2 px-2 py-1.5 transition-colors ${
                        isActive
                          ? 'bg-brand-blue-primary/30'
                          : 'hover:bg-white/5'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) return;
                          onSelectPage(index);
                          close();
                        }}
                        {...tourFieldAttr(
                          'drawing.page-item',
                          'drawing',
                          String(index + 1)
                        )}
                        aria-label={`Page ${index + 1}`}
                        aria-current={isActive ? 'page' : undefined}
                        disabled={isEditing}
                        className="flex-1 flex items-center gap-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light rounded-sm disabled:cursor-text"
                      >
                        <span
                          className={`w-12 h-9 shrink-0 rounded border border-white/10 bg-white/5 overflow-hidden relative ${
                            isActive ? 'ring-1 ring-brand-blue-light' : ''
                          }`}
                        >
                          <PageThumbnail
                            page={page}
                            liveObjects={
                              isActive ? activePageObjects : undefined
                            }
                            subcollectionMigrated={subcollectionMigrated}
                          />
                        </span>
                        {isEditing ? (
                          <InlineTitle
                            key={`row-${page.id}-edit`}
                            value={pageLabel(page, index)}
                            autoFocusOnMount
                            onCommit={(next) => {
                              onRenamePage(index, next);
                              setEditingRowIndex(-1);
                            }}
                            onCancel={() => setEditingRowIndex(-1)}
                          />
                        ) : (
                          <span
                            className={`font-mono text-xs tabular-nums truncate ${
                              isActive ? 'text-white' : 'text-slate-300'
                            }`}
                          >
                            {pageLabel(page, index)}
                          </span>
                        )}
                      </button>
                      <IconButton
                        icon={<Pencil className="w-3.5 h-3.5" />}
                        label={`Rename page ${index + 1}`}
                        variant="on-dark"
                        size="xs"
                        shape="tight"
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingRowIndex(isEditing ? -1 : index);
                        }}
                        {...tourFieldAttr(
                          'drawing.page-rename',
                          'drawing',
                          String(index + 1)
                        )}
                      />
                      {onDeletePage && (
                        <button
                          type="button"
                          {...tourFieldAttr(
                            'drawing.page-remove',
                            'drawing',
                            String(index + 1)
                          )}
                          onClick={() => onDeletePage(index)}
                          disabled={pages.length <= 1}
                          title={`Delete page ${index + 1}`}
                          aria-label={`Page ${index + 1} actions`}
                          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity p-1 rounded-sm text-red-300 hover:bg-red-500/20 hover:text-red-200 disabled:opacity-20 disabled:hover:bg-transparent"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                {...tourTypeAttr('drawing.page-menu-add', 'drawing')}
                onClick={() => onAddPage()}
                aria-label="Add page"
                className="border-t border-white/10 px-3 py-2 text-sm text-slate-200 hover:bg-white/5 flex items-center gap-2 transition-colors focus-visible:outline-hidden focus-visible:bg-white/5"
              >
                <Plus className="w-4 h-4" />
                Add page
              </button>
            </div>,
            document.body
          )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 shrink-0">
      <button
        type="button"
        {...tourTypeAttr('drawing.add-page', 'drawing')}
        onClick={onAddPage}
        title="Add page"
        aria-label="Add page"
        className={`${chipBase} px-2 gap-1 text-xs font-medium`}
      >
        <Plus className="w-4 h-4" />
        <span>Add page</span>
      </button>
      <InlineTitle
        key={`title-${pages[currentPage].id}`}
        value={currentTitle}
        onCommit={(next) => onRenamePage(currentPage, next)}
      />
    </div>
  );
};

const InlineTitle: React.FC<{
  value: string;
  onCommit: (next: string) => void;
  onCancel?: () => void;
  autoFocusOnMount?: boolean;
}> = ({ value, onCommit, onCancel, autoFocusOnMount = false }) => {
  const [isEditing, setIsEditing] = useState(autoFocusOnMount);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isCancellingRef = useRef(false);
  // Intentional render-body ref sync (CLAUDE.md pattern): reset when a new
  // edit session opens so a prior cancel flag doesn't leak across sessions.
  // eslint-disable-next-line react-hooks/refs -- intentional render-body ref sync (CLAUDE.md pattern)
  if (isEditing) isCancellingRef.current = false;

  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    if (!isEditing) setDraft(value);
  }

  useEffect(() => {
    if (!isEditing) return;
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(id);
  }, [isEditing]);

  const commit = () => {
    if (isCancellingRef.current) {
      isCancellingRef.current = false;
      return;
    }
    onCommit(draft);
    setIsEditing(false);
  };

  const cancel = () => {
    isCancellingRef.current = true;
    setDraft(value);
    setIsEditing(false);
    onCancel?.();
  };

  if (!isEditing) {
    return (
      <button
        type="button"
        {...tourTypeAttr('drawing.page-title', 'drawing')}
        onClick={() => setIsEditing(true)}
        title="Rename page"
        aria-label={`Rename "${value}"`}
        className="h-7 px-2 max-w-[140px] truncate rounded-md text-xs text-slate-200 font-medium hover:bg-white/10 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
      >
        {value}
      </button>
    );
  }

  return (
    // no-tour-anchor: edit state of the anchored page title button
    <input
      ref={inputRef}
      type="text"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancel();
        }
        e.stopPropagation();
      }}
      aria-label="Page title"
      className="h-7 px-2 max-w-[160px] rounded-md text-xs bg-slate-800 text-white ring-1 ring-brand-blue-light focus:outline-hidden focus:ring-2"
    />
  );
};

const PageThumbnail: React.FC<{
  page: DrawingPage;
  liveObjects?: DrawableObject[];
  subcollectionMigrated?: boolean;
}> = ({ page, liveObjects, subcollectionMigrated = false }) => {
  const objects = liveObjects ?? page.objects ?? [];
  if (objects.length > 0) {
    const bboxes = objects.map((obj) => getBoundingBox(obj));
    const maxX = bboxes.reduce((m, b) => Math.max(m, b.x + b.w), 0);
    const maxY = bboxes.reduce((m, b) => Math.max(m, b.y + b.h), 0);
    const W = Math.max(maxX, 1);
    const H = Math.max(maxY, 1);
    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        className="absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        {bboxes.map((b, i) => (
          <rect
            key={i}
            x={b.x}
            y={b.y}
            width={Math.max(b.w, 1)}
            height={Math.max(b.h, 1)}
            fill="none"
            stroke="rgba(226, 232, 240, 0.6)"
            strokeWidth={Math.max(W, H) * 0.012}
          />
        ))}
      </svg>
    );
  }
  if (subcollectionMigrated) {
    return (
      <span
        className="absolute inset-1 rounded-xs bg-white/10"
        aria-hidden="true"
      />
    );
  }
  return null;
};

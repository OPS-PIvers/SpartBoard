import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
} from 'react';
import { createPortal } from 'react-dom';
import { FolderPlus, X } from 'lucide-react';
import { useLongPress } from '@/hooks/useLongPress';
import {
  useSortable,
  SortableContext,
  rectSortingStrategy,
} from '@dnd-kit/sortable';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { useClickOutside } from '@/hooks/useClickOutside';
import { isEscapeFromWidgetInput } from '@/utils/domHelpers';
import { GlassCard } from '@/components/common/GlassCard';
import { useTourFrameHold } from '@/components/tours/tourFrame';
import { DockIcon } from './DockIcon';
import { DockLabel } from './DockLabel';
import { SortableFolderWidget } from './SortableFolderWidget';
import { TOOLS } from '@/config/tools';
import { Z_INDEX } from '@/config/zIndex';
import {
  DockFolder,
  WidgetType,
  GlobalStyle,
  WidgetData,
  InternalToolType,
  DockPosition,
} from '@/types';
import { beginWidgetDrag, endWidgetDrag } from '@/utils/widgetDragFlag';
import { tourFieldAttr } from '@/config/tourAnchors';
import { reorderPreservingHidden } from './folderPermissions';
import { SectionLabel } from '@/components/common/SectionLabel';

interface FolderItemProps {
  folder: DockFolder;
  onAdd: (type: WidgetType | InternalToolType) => void;
  onRename: (id: string) => void;
  onDelete: (id: string) => void;
  isEditMode: boolean;
  onLongPress: () => void;
  minimizedWidgetsByType: Record<WidgetType, WidgetData[]>;
  onRemoveItem: (folderId: string, type: WidgetType | InternalToolType) => void;
  onReorder: (
    folderId: string,
    newItems: (WidgetType | InternalToolType)[]
  ) => void;
  globalStyle: GlobalStyle;
  dockPosition?: DockPosition;
  // Same permission gate Dock.tsx applies to top-level items; filters folder contents without touching folder.items.
  canAccessTool: (type: WidgetType | InternalToolType) => boolean;
}

// Folder Item Component
export const FolderItem = React.memo(
  ({
    folder,
    onAdd,
    onRename,
    onDelete,
    isEditMode,
    onLongPress,
    minimizedWidgetsByType,
    onRemoveItem,
    onReorder,
    globalStyle,
    dockPosition = 'bottom',
    canAccessTool,
  }: FolderItemProps) => {
    // Filtered view for rendering; folder.items stays untouched so a restored permission returns the item to its slot.
    const visibleItems = useMemo(
      () => (folder.items ?? []).filter((type) => canAccessTool(type)),
      [folder.items, canAccessTool]
    );

    const {
      attributes,
      listeners,
      setNodeRef,
      transform,
      transition,
      isDragging,
    } = useSortable({
      id: folder.id,
      disabled: !isEditMode,
    });

    const [showPopover, setShowPopover] = useState(false);
    const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
    useTourFrameHold(() => {
      setShowPopover(false);
      return () => undefined;
    });
    const buttonRef = useRef<HTMLButtonElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
      if (showPopover && buttonRef.current) {
        setAnchorRect(buttonRef.current.getBoundingClientRect());
      } else {
        setAnchorRect(null);
      }
    }, [showPopover]);

    // DND Sensors for internal folder sorting
    const sensors = useSensors(
      useSensor(PointerSensor, {
        activationConstraint: {
          distance: 5,
        },
      })
    );

    const longPress = useLongPress(onLongPress, {
      disabled: isEditMode,
      onPointerDown: listeners?.onPointerDown,
    });

    useClickOutside(popoverRef, () => setShowPopover(false), [buttonRef]);

    // Portalled outside any `.widget` ancestor — stop Escape reaching DashboardView's global handler (see ToolDockItem).
    useEffect(() => {
      if (!showPopover) return undefined;
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        if (isEscapeFromWidgetInput(e)) return;
        e.stopPropagation();
        setShowPopover(false);
        buttonRef.current?.focus();
      };
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }, [showPopover, buttonRef]);

    const handleDragEnd = useCallback(
      (event: DragEndEvent) => {
        endWidgetDrag();
        const { active, over } = event;
        if (active.id !== over?.id) {
          const newItems = reorderPreservingHidden(
            folder.items ?? [],
            visibleItems,
            active.id as WidgetType | InternalToolType,
            over?.id as WidgetType | InternalToolType
          );
          if (newItems) {
            onReorder(folder.id, newItems);
          }
        }
      },
      [folder.id, folder.items, visibleItems, onReorder]
    );

    const style = {
      transform: CSS.Translate.toString(transform),
      transition,
      opacity: isDragging ? 0.3 : 1,
      zIndex: isDragging ? Z_INDEX.dockDragging : 'auto',
    };

    return (
      <div
        ref={setNodeRef}
        style={style}
        className="relative flex flex-col items-center"
      >
        {showPopover &&
          anchorRect &&
          createPortal(
            <GlassCard
              globalStyle={globalStyle}
              ref={popoverRef}
              style={
                dockPosition === 'left'
                  ? {
                      position: 'fixed',
                      left: anchorRect.right + 12,
                      top: Math.max(
                        12,
                        Math.min(
                          anchorRect.top + anchorRect.height / 2,
                          window.innerHeight - 12
                        )
                      ),
                      translate: '0 -50%',
                      zIndex: Z_INDEX.popover,
                    }
                  : dockPosition === 'right'
                    ? {
                        position: 'fixed',
                        right: window.innerWidth - anchorRect.left + 12,
                        top: Math.max(
                          12,
                          Math.min(
                            anchorRect.top + anchorRect.height / 2,
                            window.innerHeight - 12
                          )
                        ),
                        translate: '0 -50%',
                        zIndex: Z_INDEX.popover,
                      }
                    : {
                        position: 'fixed',
                        left: anchorRect.left + anchorRect.width / 2,
                        bottom: window.innerHeight - anchorRect.top + 12,
                        translate: '-50% 0',
                        zIndex: Z_INDEX.popover,
                      }
              }
              className={`w-64 p-4 animate-in fade-in duration-200 ${
                dockPosition === 'left'
                  ? 'slide-in-from-left-2'
                  : dockPosition === 'right'
                    ? 'slide-in-from-right-2'
                    : 'slide-in-from-bottom-2'
              }`}
            >
              <div className="flex justify-between items-center mb-3">
                <SectionLabel as="h4" weight="black" space="none">
                  {folder.name}
                </SectionLabel>
                <button
                  {...tourFieldAttr('dock.folder-rename', 'folders', folder.id)}
                  onClick={() => {
                    onRename(folder.id);
                    setShowPopover(false);
                  }}
                  className="text-xxxs font-black uppercase tracking-widest text-brand-blue-primary hover:underline"
                >
                  Rename
                </button>
              </div>
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={beginWidgetDrag}
                onDragEnd={handleDragEnd}
                onDragCancel={endWidgetDrag}
              >
                <SortableContext
                  items={visibleItems}
                  strategy={rectSortingStrategy}
                >
                  <div className="grid grid-cols-3 gap-3">
                    {visibleItems.map((type) => {
                      const tool = TOOLS.find((t) => t.type === type);
                      if (!tool) return null;

                      // Internal tools don't have minimized widgets
                      const minimizedCount =
                        type === 'record' || type === 'magic'
                          ? 0
                          : (minimizedWidgetsByType[type as WidgetType]
                              ?.length ?? 0);

                      return (
                        <SortableFolderWidget
                          key={type}
                          type={type}
                          tool={tool}
                          minimizedCount={minimizedCount}
                          isEditMode={isEditMode}
                          onRemove={() => onRemoveItem(folder.id, type)}
                          onAdd={() => {
                            onAdd(type);
                            setShowPopover(false);
                          }}
                          onLongPress={onLongPress}
                        />
                      );
                    })}
                    {(folder.items ?? []).length === 0 && (
                      <div className="col-span-3 py-4 text-center text-xxs text-slate-300 italic">
                        Drag items here to add them
                      </div>
                    )}
                    {(folder.items ?? []).length > 0 &&
                      visibleItems.length === 0 && (
                        <div className="col-span-3 py-4 text-center text-xxs text-slate-300 italic">
                          Items unavailable
                        </div>
                      )}
                  </div>
                </SortableContext>
              </DndContext>
            </GlassCard>,
            document.body
          )}

        <div
          className={`relative group/folder ${isEditMode ? 'animate-jiggle' : ''}`}
          data-folder-id={folder.id}
        >
          {isEditMode && (
            <button
              {...tourFieldAttr('dock.folder-delete', 'folders', folder.id)}
              onClick={(e) => {
                e.stopPropagation();
                onDelete(folder.id);
              }}
              className="absolute -top-2 -right-2 z-controls bg-red-500 text-white rounded-full p-1 shadow-md hover:scale-110 transition-all"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}

          <button
            ref={buttonRef}
            {...attributes}
            {...listeners}
            {...tourFieldAttr('dock.folder-open', 'folders', folder.id)}
            onPointerDown={longPress.onPointerDown}
            onPointerUp={longPress.onPointerUp}
            onPointerLeave={longPress.onPointerUp}
            onPointerMove={longPress.onPointerMove}
            onPointerCancel={longPress.onPointerCancel}
            onClick={() => setShowPopover(true)}
            className={`group flex flex-col items-center gap-1 min-w-[50px] transition-transform duration-160 ease-out active:scale-95 relative ${
              isEditMode
                ? 'cursor-grab active:cursor-grabbing touch-none'
                : dockPosition === 'left' || dockPosition === 'right'
                  ? 'touch-pan-y'
                  : 'touch-pan-x'
            }`}
          >
            <DockIcon
              color="bg-slate-200/50"
              className="backdrop-blur-md shadow-inner border border-white/20 grid grid-cols-2 gap-0.5 overflow-hidden group-hover:bg-slate-200/80 transition-colors p-1.5"
            >
              {visibleItems.slice(0, 4).map((type, i) => {
                const tool = TOOLS.find((t) => t.type === type);
                return (
                  <div
                    key={`${type}-${i}`}
                    className={`${tool?.color ?? 'bg-slate-400'} w-full h-full rounded-[3px]`}
                  />
                );
              })}
              {visibleItems.length === 0 && (
                <div className="col-span-2 row-span-2 flex items-center justify-center opacity-20 text-slate-600">
                  <FolderPlus className="w-4 h-4" />
                </div>
              )}
            </DockIcon>
            <DockLabel>{folder.name}</DockLabel>
          </button>
        </div>
      </div>
    );
  }
);

FolderItem.displayName = 'FolderItem';

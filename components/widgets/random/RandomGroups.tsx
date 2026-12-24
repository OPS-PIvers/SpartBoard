import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Users, Pencil, Palette } from 'lucide-react';
import { useDroppable } from '@dnd-kit/core';
import { RandomGroup, SharedGroup } from '@/types';
import { StudentChip } from './StudentChip';
import { SCOREBOARD_COLORS } from '@/config/scoreboard';
import { tourFieldAttr } from '@/config/tourAnchors';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { isEscapeFromWidgetInput } from '@/utils/domHelpers';
import { isImeComposing } from '@/utils/imeComposing';
import {
  LIGHT_GROUP_COLORS,
  defaultGroupLook,
  isPlainGroupName,
} from './groupNames';
import { chipMeasurer, pickGroupLayout } from './groupChipFit';

export type GroupControls = 'always' | 'selected' | 'hidden';

interface RandomGroupsProps {
  displayResult: string | string[] | string[][] | RandomGroup[] | null;
  sharedGroups?: SharedGroup[];
  groupNamePrefix?: string;
  editable?: boolean;
  lockedNames?: string[];
  onToggleLock?: (name: string) => void;
  onRenameGroup?: (groupId: string, newName: string) => void;
  onChangeGroupColor?: (groupId: string, color: string | null) => void;
  groupLooks?: boolean;
  groupControls?: GroupControls;
  formatName?: (name: string) => string;
  textScale?: number;
}

interface GroupDropZoneProps {
  groupId: string;
  groupName: string;
  groupNumber: number;
  headerColorClass: string;
  defaultColorClass: string;
  children: React.ReactNode;
  editable: boolean;
  controls: GroupControls;
  onRename?: (newName: string) => void;
  onChangeColor?: (color: string | null) => void;
}

const GroupDropZone: React.FC<GroupDropZoneProps> = ({
  groupId,
  groupName,
  groupNumber,
  headerColorClass,
  defaultColorClass,
  children,
  editable,
  controls,
  onRename,
  onChangeColor,
}) => {
  const dropId = `group:${groupId}`;
  const { isOver, setNodeRef } = useDroppable({
    id: dropId,
    disabled: !editable,
  });

  const [editingName, setEditingName] = useState(false);
  const [draft, setDraft] = useState(groupName);
  const [lastGroupName, setLastGroupName] = useState(groupName);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [colorPickerAnchor, setColorPickerAnchor] = useState<{
    top: number;
    right: number;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const colorPickerRef = useRef<HTMLDivElement>(null);
  const paletteButtonRef = useRef<HTMLButtonElement>(null);
  const cancelledRef = useRef(false);
  const renameEnabled = editable && !!onRename;
  const clickToRename = renameEnabled && controls === 'always';
  const colorEnabled = editable && !!onChangeColor;
  const controlClass = `shrink-0 opacity-70 hover:opacity-100 transition-opacity rounded-sm ${
    controls === 'hidden' ? 'invisible' : ''
  }`;
  const nameStyle: React.CSSProperties = {
    fontSize: 'calc(clamp(11px, 6cqmin, 22px) * var(--widget-text-scale, 1))',
  };

  if (groupName !== lastGroupName) {
    setLastGroupName(groupName);
    if (!editingName) setDraft(groupName);
  }

  useEffect(() => {
    if (editingName) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingName]);

  useEffect(() => {
    if (!colorPickerOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (paletteButtonRef.current?.contains(e.target as Node)) return;
      if (!colorPickerRef.current?.contains(e.target as Node)) {
        setColorPickerOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [colorPickerOpen]);

  useEffect(() => {
    if (!colorPickerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isEscapeFromWidgetInput(e)) return;
      e.stopPropagation();
      setColorPickerOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [colorPickerOpen]);

  useEffect(() => {
    if (!colorPickerOpen) return;
    const updateAnchor = () => {
      const rect = paletteButtonRef.current?.getBoundingClientRect();
      if (!rect) return;
      setColorPickerAnchor({
        top: rect.bottom + 4,
        right: window.innerWidth - rect.right,
      });
    };
    updateAnchor();
    window.addEventListener('resize', updateAnchor);
    window.addEventListener('scroll', updateAnchor, true);
    return () => {
      window.removeEventListener('resize', updateAnchor);
      window.removeEventListener('scroll', updateAnchor, true);
    };
  }, [colorPickerOpen]);

  const commit = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    setEditingName(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== groupName) {
      onRename?.(trimmed);
    } else {
      setDraft(groupName);
    }
  };

  const cancel = () => {
    cancelledRef.current = true;
    setEditingName(false);
    setDraft(groupName);
  };

  const startRename = () => {
    cancelledRef.current = false;
    setEditingName(true);
  };

  return (
    <div
      ref={editable ? setNodeRef : null}
      className={`rounded-xl flex flex-col shadow-xs min-w-0 min-h-0 border transition-colors bg-white ${
        isOver
          ? 'border-brand-blue-primary/60 ring-2 ring-brand-blue-primary/30'
          : 'border-slate-200'
      }`}
      style={{
        containerType: 'size',
      }}
    >
      {/* Header band — colored to identify the group from across the
          classroom. Always-visible pencil + palette icons keep rename and
          recolor reachable on touch screens (no hover-revealed actions).
          The header carries its own rounded-top so we don't need
          overflow:hidden on the card — which would clip the color-picker
          popover beyond the card edge. */}
      <div
        className={`${headerColorClass} ${
          LIGHT_GROUP_COLORS.has(headerColorClass)
            ? 'text-slate-900'
            : 'text-white'
        } flex items-center shrink-0 relative rounded-t-[calc(0.75rem-1px)]`}
        style={{
          padding: 'clamp(2px, 0.8cqmin, 6px) clamp(6px, 2cqmin, 12px)',
          gap: 'clamp(4px, 1.5cqmin, 10px)',
        }}
      >
        {editingName ? (
          // no-tour-anchor: inline rename box that opens from the anchored pencil button
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => {
              if (!e.currentTarget?.isConnected) return;
              commit();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (isImeComposing(e)) return;
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="flex-1 min-w-0 bg-white/15 text-inherit tracking-wider font-black border-0 rounded-sm outline-hidden focus:bg-white/25 placeholder:text-white/60"
            style={{
              fontSize:
                'calc(clamp(11px, 6cqmin, 22px) * var(--widget-text-scale, 1))',
              padding: 'clamp(2px, 0.8cqmin, 6px) clamp(4px, 1.5cqmin, 8px)',
            }}
            aria-label={`Rename ${groupName}`}
          />
        ) : renameEnabled && controls === 'selected' ? (
          // no-tour-anchor: same action as the anchored pencil beside it
          <button
            type="button"
            className="flex-1 min-w-0 truncate rounded-sm text-left tracking-wider font-black cursor-text hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-current"
            style={nameStyle}
            title={`Rename ${groupName}`}
            onClick={startRename}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {groupName}
          </button>
        ) : (
          <span
            className={`flex-1 min-w-0 truncate tracking-wider font-black select-none ${
              clickToRename ? 'cursor-text' : ''
            }`}
            style={nameStyle}
            title={
              clickToRename
                ? `${groupName} (click pencil or double-click to rename)`
                : groupName
            }
            onDoubleClick={clickToRename ? startRename : undefined}
          >
            {groupName}
          </span>
        )}
        {renameEnabled && !editingName && (
          <button
            type="button"
            className={controlClass}
            onClick={(e) => {
              e.stopPropagation();
              startRename();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            {...tourFieldAttr(
              'random.group-rename',
              'random',
              String(groupNumber)
            )}
            aria-label={`Rename ${groupName}`}
            title={`Rename ${groupName}`}
            style={{ padding: 'clamp(2px, 0.6cqmin, 4px)' }}
          >
            <Pencil
              style={{
                width: 'clamp(12px, 3.5cqmin, 18px)',
                height: 'clamp(12px, 3.5cqmin, 18px)',
              }}
            />
          </button>
        )}
        {colorEnabled && (
          <button
            ref={paletteButtonRef}
            type="button"
            className={controlClass}
            onClick={(e) => {
              e.stopPropagation();
              setColorPickerOpen((prev) => !prev);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            {...tourFieldAttr(
              'random.group-color',
              'random',
              String(groupNumber)
            )}
            aria-label={`Change ${groupName} color`}
            aria-expanded={colorPickerOpen}
            title="Change header color"
            style={{ padding: 'clamp(2px, 0.6cqmin, 4px)' }}
          >
            <Palette
              style={{
                width: 'clamp(12px, 3.5cqmin, 18px)',
                height: 'clamp(12px, 3.5cqmin, 18px)',
              }}
            />
          </button>
        )}
        {/* Color-picker popover lives in a portal so it can extend past the
            group card and the parent grid's overflow-hidden without being
            clipped. Positioned from the palette button's bounding rect. */}
        {colorEnabled &&
          colorPickerOpen &&
          colorPickerAnchor &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={colorPickerRef}
              className="fixed z-1000 bg-white border border-slate-200 rounded-lg shadow-xl p-2"
              style={{
                top: colorPickerAnchor.top,
                right: colorPickerAnchor.right,
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="grid grid-cols-6 gap-2">
                {/* Default swatch (no override stored). */}
                <button
                  type="button"
                  onClick={() => {
                    onChangeColor?.(null);
                    setColorPickerOpen(false);
                  }}
                  className={`w-6 h-6 rounded-full ${defaultColorClass} border-2 border-white ring-1 ring-slate-200 hover:scale-110 transition-transform`}
                  {...tourFieldAttr(
                    'random.group-color-swatch',
                    'random',
                    'default'
                  )}
                  aria-label="Reset to default color"
                  title="Default"
                />
                {SCOREBOARD_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => {
                      onChangeColor?.(color);
                      setColorPickerOpen(false);
                    }}
                    className={`w-6 h-6 rounded-full ${color} border-2 border-white ring-1 ring-slate-200 hover:scale-110 transition-transform`}
                    {...tourFieldAttr(
                      'random.group-color-swatch',
                      'random',
                      color.replace('bg-', '')
                    )}
                    aria-label={`Set color to ${color.replace('bg-', '').replace('-', ' ')}`}
                    title={color.replace('bg-', '').replace('-', ' ')}
                  />
                ))}
              </div>
            </div>,
            document.body
          )}
      </div>
      <div
        className="flex-1 min-h-0 flex flex-col"
        style={{ padding: 'clamp(6px, 2cqmin, 14px)' }}
      >
        {children}
      </div>
    </div>
  );
};

export const RandomGroups: React.FC<RandomGroupsProps> = ({
  displayResult,
  sharedGroups,
  groupNamePrefix = 'Group',
  editable = false,
  lockedNames,
  onToggleLock,
  onRenameGroup,
  onChangeGroupColor,
  groupLooks = false,
  groupControls = 'always',
  formatName,
  textScale = 1,
}) => {
  const groups = useMemo(() => {
    if (
      Array.isArray(displayResult) &&
      (displayResult.length === 0 ||
        Array.isArray(displayResult[0]) ||
        (typeof displayResult[0] === 'object' && displayResult[0] !== null))
    ) {
      return displayResult as (string[] | RandomGroup)[];
    }
    return [];
  }, [displayResult]);

  const showEmptyState =
    !displayResult ||
    !Array.isArray(displayResult) ||
    displayResult.length === 0 ||
    (displayResult.length > 0 &&
      !Array.isArray(displayResult[0]) &&
      typeof displayResult[0] !== 'object');

  const gridRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [fontFamily, setFontFamily] = useState('Lexend, sans-serif');

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setDims({ w: width, h: height });
      }
      setFontFamily(getComputedStyle(el).fontFamily || 'Lexend, sans-serif');
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const show = formatName ?? ((name: string) => name);
  const shownNames = groups.flatMap((g) =>
    (Array.isArray(g) ? g : (g.names ?? [])).map(show)
  );
  const maxChipsPerGroup = groups.reduce((m, g) => {
    const len = Array.isArray(g) ? g.length : (g.names?.length ?? 0);
    return Math.max(m, len);
  }, 1);
  const lockedSet = useMemo(() => new Set(lockedNames ?? []), [lockedNames]);

  const chipFit = pickGroupLayout({
    groupCount: groups.length,
    width: dims.w,
    height: dims.h,
    rowCount: maxChipsPerGroup,
    names: shownNames,
    measure: chipMeasurer(fontFamily),
    textScale,
  });
  const { cols } = chipFit;
  const rows = groups.length > 0 ? chipFit.rows : 1;
  const chipFontSize = `${chipFit.fontPx}px`;

  return (
    <div
      ref={gridRef}
      className="flex-1 w-full grid overflow-hidden"
      style={{
        gridTemplateColumns: `repeat(${cols}, 1fr)`,
        gridTemplateRows: `repeat(${rows}, 1fr)`,
        gap: 'clamp(6px, 2cqmin, 16px)',
        padding: 'clamp(4px, 1.2cqmin, 10px) 0',
      }}
    >
      {groups.map((groupItem, i) => {
        const groupNames = Array.isArray(groupItem)
          ? groupItem
          : groupItem.names;
        const groupId =
          !Array.isArray(groupItem) && 'id' in groupItem ? groupItem.id : null;

        const look = groupLooks ? defaultGroupLook(i) : null;
        let groupName = look?.name ?? `${groupNamePrefix} ${i + 1}`;
        const defaultColorClass = look?.color ?? 'bg-brand-blue-primary';
        let headerColorClass = defaultColorClass;
        if (groupId && sharedGroups) {
          const shared = sharedGroups.find((g) => g.id === groupId);
          if (shared) {
            if (
              shared.name?.trim() &&
              !(groupLooks && isPlainGroupName(shared.name, i))
            ) {
              groupName = shared.name;
            }
            if (shared.color) headerColorClass = shared.color;
          }
        }

        if (!groupNames) return null;

        const key = groupId ?? `${groupNamePrefix}-${i}`;
        const dropZoneId = groupId ?? `__no_id__:${i}`;

        const rowCount = Math.max(groupNames.length, 1);
        const maxChars = Math.max(1, ...groupNames.map((n) => show(n).length));
        const widthCqw = Math.max(
          4,
          Math.min(40, Math.round(120 / Math.max(maxChars + 3, 1)))
        );
        const heightCqh = Math.max(5, Math.floor(70 / rowCount));

        const body =
          editable && onToggleLock ? (
            <div
              className="flex-1 min-h-0 grid overflow-hidden"
              style={{
                gridAutoRows: 'minmax(0, 1fr)',
                gap: 'clamp(2px, 0.8cqmin, 6px)',
              }}
            >
              {groupNames.length === 0 ? (
                <div
                  className="self-center text-slate-400/80 italic text-center"
                  style={{
                    fontSize:
                      'calc(clamp(10px, 3cqmin, 14px) * var(--widget-text-scale, 1))',
                    padding: 'clamp(6px, 2cqmin, 14px) 0',
                  }}
                >
                  Drop students here
                </div>
              ) : (
                groupNames.map((name) => (
                  <StudentChip
                    key={name}
                    name={name}
                    dragId={`chip:${dropZoneId}:${name}`}
                    sourceZoneId={dropZoneId}
                    locked={lockedSet.has(name)}
                    onToggleLock={onToggleLock}
                    variant="row"
                    fontSize={chipFontSize}
                    label={formatName ? formatName(name) : undefined}
                    centered
                    spacer={chipFit.spacer}
                  />
                ))
              )}
            </div>
          ) : (
            <div
              className="flex-1 min-h-0 flex flex-col justify-center overflow-hidden"
              style={{ gap: 'clamp(3px, 1.5cqmin, 10px)' }}
            >
              {groupNames.map((name, ni) => (
                <div
                  key={ni}
                  className="text-slate-700 font-bold whitespace-nowrap overflow-hidden text-ellipsis leading-tight"
                  style={{
                    fontSize: `calc(clamp(8px, min(${widthCqw}cqw, ${heightCqh}cqh), 72px) * var(--widget-text-scale, 1))`,
                  }}
                >
                  {show(name)}
                </div>
              ))}
            </div>
          );

        return (
          <GroupDropZone
            key={key}
            groupId={dropZoneId}
            groupName={groupName}
            groupNumber={i + 1}
            headerColorClass={headerColorClass}
            defaultColorClass={defaultColorClass}
            editable={editable}
            controls={groupControls}
            onRename={
              onRenameGroup && groupId
                ? (newName) => onRenameGroup(groupId, newName)
                : undefined
            }
            onChangeColor={
              onChangeGroupColor && groupId
                ? (color) => onChangeGroupColor(groupId, color)
                : undefined
            }
          >
            {body}
          </GroupDropZone>
        );
      })}
      {showEmptyState && (
        <ScaledEmptyState
          icon={Users}
          title="Click Randomize to Group"
          className="col-span-full row-span-full"
          iconClassName="text-slate-300 opacity-20"
          titleClassName="text-slate-300 italic"
        />
      )}
    </div>
  );
};

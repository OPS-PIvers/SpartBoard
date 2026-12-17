import { Button } from '@/components/common/Button';
import React, {
  useCallback,
  useMemo,
  useRef,
  useLayoutEffect,
  useState,
} from 'react';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { useDashboard } from '@/context/useDashboard';
import { hexToRgba } from '@/utils/styles';
import { useRosterGroupsGate } from '@/hooks/useRosterGroupsGate';
import { rosterGroupMemberIds } from '@/utils/rosterGroups';
import {
  ChecklistConfig,
  ChecklistItem,
  WidgetData,
  DEFAULT_GLOBAL_STYLE,
} from '@/types';
import { ListPlus, Plus, Users } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SelectClassButton } from '@/components/common/SelectClassButton';
import { ActiveClassChip } from '@/components/common/ActiveClassChip';
import { useWidgetRoster } from '@/components/common/useWidgetRoster';
import { WidgetLayout } from '../WidgetLayout';
import { ChecklistCard } from './components/ChecklistCard';
import { resolveTextPresetMultiplier } from '@/config/widgetAppearance';
import { tourAttr } from '@/config/tourAnchors';
import { useIsActiveBoardReadOnly } from '@/context/dashboardCanvasStore';
import { markSettingsOpenedLocally } from '@/components/settings/settingsOpenSignal';
import { liveConnections } from '@/utils/connectionEngine';
import { reportHandAction } from '@/utils/connectionSignals';
import { useToolLabel } from '@/hooks/useToolLabel';
import { LazyLinkDialog } from '@/components/common/links/LazyLinkDialog';
import { useLinksEnabled } from '@/components/common/links/useLinksEnabled';
import { linkTargetTitle } from '@/components/common/links/linkTargets';
import { useOpenLinkTarget } from '@/components/common/links/useOpenLinkTarget';
import type { LinkTarget, TaskLink } from '@/types';

/** A task with new text; links whose words are gone from it are dropped. */
function withText(item: ChecklistItem, text: string): ChecklistItem {
  const links = item.links?.filter((l) => text.includes(l.text));
  const base = { id: item.id, text, completed: item.completed };
  return links?.length ? { ...base, links } : base;
}

export const ChecklistWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget, rosters, activeDashboard } = useDashboard();
  const isActiveBoardReadOnly = useIsActiveBoardReadOnly();
  const globalStyle = activeDashboard?.globalStyle ?? DEFAULT_GLOBAL_STYLE;
  const config = widget.config as ChecklistConfig;
  const {
    items = [],
    mode = 'manual',
    rosterMode = 'class',
    firstNames = '',
    lastNames = '',
    completedNames = [],
    rosterPoolGroupId = null,
    scaleMultiplier = 1,
    fontFamily = 'global',
    cardColor = '#ffffff',
    cardOpacity = 1,
    fontColor = '#334155',
    textSizePreset,
  } = config;

  const sm = resolveTextPresetMultiplier(textSizePreset, scaleMultiplier);

  const getFontClass = () => {
    if (fontFamily === 'global') return `font-${globalStyle.fontFamily}`;
    if (fontFamily.startsWith('font-')) return fontFamily;
    return `font-${fontFamily}`;
  };

  const widgetRoster = useWidgetRoster(widget, { stamp: true });
  const activeRoster = widgetRoster.roster ?? undefined;
  const rosterGroupsEnabled = useRosterGroupsGate();

  const students = useMemo((): { id: string; label: string }[] => {
    if (mode !== 'roster') return [];

    if (rosterMode === 'class' && activeRoster) {
      // Pool: a saved class group narrows the list. `completedNames` is left
      // alone, so a student the pool hides keeps their tick when it widens.
      const inPool = rosterGroupMemberIds(
        activeRoster,
        rosterPoolGroupId,
        rosterGroupsEnabled
      );
      return activeRoster.students
        .filter((s) => !inPool || inPool.has(s.id))
        .map((s) => ({
          id: s.id,
          label: `${s.firstName} ${s.lastName}`.trim(),
        }));
    }

    const firsts = firstNames
      .split('\n')
      .map((n) => n.trim())
      .filter((n) => n);
    const lasts = lastNames
      .split('\n')
      .map((n) => n.trim())
      .filter((n) => n);
    const count = Math.max(firsts.length, lasts.length);
    const combined: { id: string; label: string }[] = [];
    for (let i = 0; i < count; i++) {
      const name = `${firsts[i] || ''} ${lasts[i] || ''}`.trim();
      if (name) combined.push({ id: name, label: name });
    }
    return combined;
  }, [
    firstNames,
    lastNames,
    mode,
    rosterMode,
    activeRoster,
    rosterPoolGroupId,
    rosterGroupsEnabled,
  ]);

  const connectionsOn = useConnectionsEnabled();
  // In a Connection Sequence, the first unchecked row is the current one, highlighted and checked off by "next".
  const inSequence =
    connectionsOn &&
    liveConnections(
      activeDashboard?.connections,
      activeDashboard?.widgets ?? []
    ).some(
      (c) =>
        c.kind === 'sequence' &&
        c.steps.some((st) => st.actions.some((a) => a.widgetId === widget.id))
    );
  const firstOpenId =
    mode === 'manual'
      ? items.find((i) => !i.completed)?.id
      : students.find((st) => !completedNames.includes(st.id))?.id;
  const currentId = inSequence ? (firstOpenId ?? null) : null;

  const latestState = useRef({
    items,
    completedNames,
    config,
    widgetId: widget.id,
    mode,
    currentId,
  });

  // Update ref synchronously during useLayoutEffect to avoid stale state issues in callbacks
  useLayoutEffect(() => {
    latestState.current = {
      items,
      completedNames,
      config,
      widgetId: widget.id,
      mode,
      currentId,
    };
  }, [items, completedNames, config, widget.id, mode, currentId]);

  const toggleItem = useCallback(
    (idOrName: string) => {
      const { items, completedNames, config, widgetId, mode, currentId } =
        latestState.current;
      // Checking off the current row by hand moves a Connection Run to its "next" step.
      if (idOrName === currentId) reportHandAction(widgetId, 'next');
      if (mode === 'manual') {
        const newItems = items.map((item) =>
          item.id === idOrName ? { ...item, completed: !item.completed } : item
        );
        updateWidget(widgetId, {
          config: { ...config, items: newItems },
        });
      } else {
        const isCompleted = completedNames.includes(idOrName);
        const nextCompleted = isCompleted
          ? completedNames.filter((n) => n !== idOrName)
          : [...completedNames, idOrName];
        updateWidget(widgetId, {
          config: {
            ...config,
            completedNames: nextCompleted,
          },
        });
      }
    },
    [updateWidget]
  );

  // ⚡ Bolt: Memoize button handlers to prevent them from being recreated on every render.
  const resetToday = useCallback(() => {
    const { mode, items, config, widgetId } = latestState.current;
    if (mode === 'manual') {
      const reset = items.map((i) => ({ ...i, completed: false }));
      updateWidget(widgetId, { config: { ...config, items: reset } });
    } else {
      updateWidget(widgetId, { config: { ...config, completedNames: [] } });
    }
  }, [updateWidget]);

  const removeCompleted = useCallback(() => {
    const { mode, items, config, widgetId } = latestState.current;
    if (mode === 'manual') {
      const remaining = items.filter((i) => !i.completed);
      updateWidget(widgetId, { config: { ...config, items: remaining } });
    }
  }, [updateWidget]);

  // Face editing: the + row adds a task and each row's pencil edits it in place.
  const faceEdit =
    mode === 'manual' && !widget.isLocked && !isActiveBoardReadOnly;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newRowId, setNewRowId] = useState<string | null>(null);
  const editingRef = useRef<string | null>(null);
  const newRowRef = useRef<string | null>(null);
  const faceRootRef = useRef<HTMLDivElement>(null);

  // Drop edit mode when editing turns off or the row being edited is gone.
  if (
    editingId &&
    (!faceEdit ||
      (editingId !== newRowId && !items.some((i) => i.id === editingId)))
  ) {
    setEditingId(null);
    setNewRowId(null);
  }

  const writeItems = useCallback(
    (next: ChecklistItem[]) => {
      const { config, widgetId } = latestState.current;
      const nextConfig = { ...config, items: next };
      latestState.current = {
        ...latestState.current,
        items: next,
        config: nextConfig,
      };
      updateWidget(widgetId, { config: nextConfig });
    },
    [updateWidget]
  );

  const endEditing = useCallback((returnFocusTo: string | null) => {
    editingRef.current = null;
    newRowRef.current = null;
    setEditingId(null);
    setNewRowId(null);
    if (returnFocusTo === null) return;
    // Keyboard users land back on the row's pencil, or on Add task.
    requestAnimationFrame(() => {
      const root = faceRootRef.current;
      const target =
        root?.querySelector<HTMLElement>(
          `[data-edit-task="${CSS.escape(returnFocusTo)}"]`
        ) ?? root?.querySelector<HTMLElement>('[data-add-task]');
      target?.focus();
    });
  }, []);

  const startEditing = useCallback((id: string) => {
    editingRef.current = id;
    newRowRef.current = null;
    setNewRowId(null);
    setEditingId(id);
  }, []);

  const addTask = () => {
    const id = crypto.randomUUID();
    editingRef.current = id;
    newRowRef.current = id;
    setNewRowId(id);
    setEditingId(id);
  };

  const commitTask = useCallback(
    (id: string, text: string, viaKeyboard: boolean) => {
      if (editingRef.current !== id) return;
      const trimmed = text.trim();
      const { items } = latestState.current;
      const exists = items.some((i) => i.id === id);
      if (newRowRef.current === id) {
        if (trimmed)
          writeItems([...items, { id, text: trimmed, completed: false }]);
      } else if (exists && !trimmed) {
        writeItems(items.filter((i) => i.id !== id));
      } else if (exists) {
        const current = items.find((i) => i.id === id);
        if (current?.text !== trimmed) {
          writeItems(
            items.map((i) => (i.id === id ? withText(i, trimmed) : i))
          );
        }
      }
      endEditing(viaKeyboard ? id : null);
    },
    [writeItems, endEditing]
  );

  const cancelTask = useCallback(
    (id: string, viaKeyboard: boolean) => {
      if (editingRef.current !== id) return;
      endEditing(viaKeyboard ? id : null);
    },
    [endEditing]
  );

  const deleteTask = useCallback(
    (id: string, viaKeyboard: boolean) => {
      if (editingRef.current !== id) return;
      const { items } = latestState.current;
      if (items.some((i) => i.id === id)) {
        writeItems(items.filter((i) => i.id !== id));
      }
      endEditing(viaKeyboard ? '' : null);
    },
    [writeItems, endEditing]
  );

  // Links: words in a task open a web page, a widget or a library item.
  const linksOn = useLinksEnabled();
  const openLink = useOpenLinkTarget();
  const toolLabel = useToolLabel();
  const linkTitle = useCallback(
    (target: LinkTarget) => linkTargetTitle(target, toolLabel),
    [toolLabel]
  );
  const [linkEdit, setLinkEdit] = useState<{
    taskId: string;
    taskText: string;
    text: string;
    existing?: TaskLink;
  } | null>(null);

  const startLink = useCallback(
    (id: string, text: string, selected: string, caret: number) => {
      commitTask(id, text, false);
      const trimmed = text.trim();
      const links =
        latestState.current.items.find((i) => i.id === id)?.links ?? [];
      // The selected words, or the link the cursor sits in, are what the dialog edits.
      const existing =
        links.find((l) => l.text === selected.trim()) ??
        (selected
          ? undefined
          : links.find((l) => {
              const at = trimmed.indexOf(l.text);
              return at >= 0 && caret >= at && caret <= at + l.text.length;
            }));
      setLinkEdit({
        taskId: id,
        taskText: trimmed,
        text: existing?.text ?? selected.trim(),
        existing,
      });
    },
    [commitTask]
  );

  const saveLink = (text: string, target: LinkTarget) => {
    if (!linkEdit) return;
    const { items } = latestState.current;
    // A task saved a moment ago may not be back from the board yet.
    const current = items.find((i) => i.id === linkEdit.taskId) ?? {
      id: linkEdit.taskId,
      text: linkEdit.taskText,
      completed: false,
    };
    let taskText = current.text;
    const oldText = linkEdit.existing?.text;
    if (oldText && oldText !== text && taskText.includes(oldText)) {
      taskText = taskText.replace(oldText, text);
    } else if (!taskText.includes(text)) {
      taskText = taskText ? `${taskText} ${text}` : text;
    }
    const links = (current.links ?? []).filter(
      (l) => l.text !== oldText && l.text !== text
    );
    const next = withText(
      { ...current, links: [...links, { text, target }] },
      taskText
    );
    writeItems(
      items.some((i) => i.id === next.id)
        ? items.map((i) => (i.id === next.id ? next : i))
        : [...items, next]
    );
    setLinkEdit(null);
  };

  const removeLink = () => {
    if (!linkEdit?.existing) return;
    const { items } = latestState.current;
    const oldText = linkEdit.existing.text;
    writeItems(
      items.map((i) =>
        i.id === linkEdit.taskId
          ? withText(
              {
                ...i,
                links: (i.links ?? []).filter((l) => l.text !== oldText),
              },
              i.text
            )
          : i
      )
    );
    setLinkEdit(null);
  };

  const shownItems: ChecklistItem[] =
    faceEdit && newRowId
      ? [...items, { id: newRowId, text: '', completed: false }]
      : items;

  const hasContent =
    mode === 'manual' ? items.length > 0 || faceEdit : students.length > 0;

  // Cards have container-type: size and fill equal fractions of the widget height.
  // Height is always the smaller dimension, so we scale relative to cqh (card height).
  // Horizontal spacing uses cqw so it stays proportional to card width.
  const fontCqh = (28 * sm).toFixed(1);
  const iconCqh = (36 * sm).toFixed(1);
  const padVCqh = (10 * sm).toFixed(1);
  const padHCqw = (3 * sm).toFixed(1);
  const gapCqw = (4 * sm).toFixed(1);
  const textSize = `clamp(11px, min(${fontCqh}cqh, ${(11 * sm).toFixed(1)}cqw), ${Math.round(48 * sm)}px)`;
  const iconSize = `clamp(14px, min(${iconCqh}cqh, ${(16 * sm).toFixed(1)}cqw), ${Math.round(56 * sm)}px)`;
  const cardPadding = `clamp(10px, ${padVCqh}cqh, ${Math.round(22 * sm)}px) clamp(8px, ${padHCqw}cqw, ${Math.round(20 * sm)}px)`;
  const cardGap = `clamp(6px, ${gapCqw}cqw, 16px)`;
  const listGap = 'min(6px, 2cqmin)';
  // Rows stop shrinking at a 44px tap target and the list scrolls instead.
  const rowMinHeight = 'max(44px, 8cqmin)';
  const lines = config.rowStyle === 'lines';
  // Wrapped rows grow to fit their text, so they size from the widget, not the row.
  const wrap = config.wrapRows === true;
  const wrapTextSize = `clamp(12px, ${(6.5 * sm).toFixed(1)}cqmin, ${Math.round(48 * sm)}px)`;
  const wrapIconSize = `clamp(14px, ${(8 * sm).toFixed(1)}cqmin, ${Math.round(56 * sm)}px)`;
  const wrapPadding = `clamp(8px, ${(3 * sm).toFixed(1)}cqmin, ${Math.round(22 * sm)}px) clamp(8px, ${(3 * sm).toFixed(1)}cqmin, ${Math.round(20 * sm)}px)`;
  const rowItemStyle: React.CSSProperties = wrap
    ? { flex: '1 0 auto', minHeight: rowMinHeight }
    : { flex: 1, minHeight: rowMinHeight, containerType: 'size' };
  const addIconSize = `clamp(16px, ${(6 * sm).toFixed(1)}cqmin, ${Math.round(32 * sm)}px)`;
  const addTextSize = `clamp(12px, ${(5 * sm).toFixed(1)}cqmin, ${Math.round(24 * sm)}px)`;
  const footerButtonSize = {
    padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
    fontSize:
      'calc(max(10px, min(12px, 2.8cqmin)) * var(--widget-text-scale, 1))',
  };

  if (
    !hasContent &&
    mode === 'roster' &&
    rosterMode === 'class' &&
    !activeRoster
  ) {
    const noClasses = rosters.length === 0;
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <ScaledEmptyState
            icon={Users}
            iconClassName="text-slate-400"
            titleClassName="text-slate-600"
            subtitleClassName="text-slate-500"
            title={noClasses ? 'No classes yet' : 'No class selected'}
            subtitle={noClasses ? 'Add a class in Classes first.' : undefined}
            action={
              noClasses ||
              widget.isLocked ||
              isActiveBoardReadOnly ? undefined : (
                <SelectClassButton
                  anchor={tourAttr(
                    'checklist.select-class',
                    widget.id,
                    widget.type
                  )}
                  onSelect={(id) => widgetRoster.selectRoster(id)}
                />
              )
            }
          />
        }
      />
    );
  }

  if (!hasContent) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <ScaledEmptyState
            icon={mode === 'manual' ? ListPlus : Users}
            iconClassName="text-slate-400"
            titleClassName="text-slate-600"
            subtitleClassName="text-slate-500"
            title={mode === 'manual' ? 'No tasks yet' : 'No students yet'}
            subtitle={
              mode === 'manual'
                ? 'Open settings to add tasks.'
                : 'Open settings to add student names.'
            }
            action={
              widget.isLocked || isActiveBoardReadOnly ? undefined : (
                <Button
                  type="button"
                  {...tourAttr(
                    'checklist.open-settings',
                    widget.id,
                    widget.type
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    markSettingsOpenedLocally(widget.id);
                    updateWidget(widget.id, { flipped: true });
                  }}
                  textCase="sentence"
                  size="sm"
                  shape="pill"
                  style={{
                    gap: 'min(8px, 2cqmin)',
                    padding:
                      'max(6px, min(8px, 2cqmin)) max(12px, min(16px, 4cqmin))',
                    fontSize:
                      'calc(max(11px, min(14px, 3.5cqmin)) * var(--widget-text-scale, 1))',
                  }}
                >
                  <Plus
                    aria-hidden="true"
                    style={{
                      width: 'max(12px, min(14px, 3.5cqmin))',
                      height: 'max(12px, min(14px, 3.5cqmin))',
                    }}
                  />
                  {mode === 'manual' ? 'Add tasks' : 'Add students'}
                </Button>
              )
            }
          />
        }
      />
    );
  }

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          ref={faceRootRef}
          className={`h-full w-full relative overflow-hidden flex flex-col group font-${globalStyle.fontFamily}`}
        >
          {mode === 'roster' && rosterMode === 'class' && (
            <div
              className="flex shrink-0 justify-end"
              style={{ padding: 'min(8px, 1.5cqmin) min(12px, 2.5cqmin) 0' }}
            >
              <ActiveClassChip
                compact
                className="min-w-0"
                rosterId={widgetRoster.rosterId}
                onSelectRoster={(id) => widgetRoster.selectRoster(id)}
                anchor={tourAttr(
                  'checklist.class-chip',
                  widget.id,
                  widget.type
                )}
                selectAnchor={tourAttr(
                  'checklist.select-class',
                  widget.id,
                  widget.type
                )}
              />
            </div>
          )}
          <div
            role="list"
            className={`${shownItems.length > 0 || mode !== 'manual' ? 'flex-1' : 'shrink-0'} min-h-0 overflow-y-auto flex flex-col ${getFontClass()}`}
            style={{
              padding: 'min(10px, 2.2cqmin) min(12px, 2.5cqmin)',
              gap: lines ? 0 : listGap,
              ...(lines
                ? {
                    backgroundColor: hexToRgba(cardColor, cardOpacity),
                    borderRadius: 'min(12px, 2.5cqmin)',
                    margin: 'min(10px, 2.2cqmin) min(12px, 2.5cqmin) 0',
                    padding: '0 min(4px, 1cqmin)',
                  }
                : {}),
            }}
          >
            {mode === 'manual'
              ? shownItems.map((item, idx) => (
                  <div
                    key={item.id}
                    role="listitem"
                    aria-current={item.id === currentId ? 'step' : undefined}
                    className={
                      item.id === currentId
                        ? 'rounded-xl ring-[3px] ring-brand-red-primary'
                        : undefined
                    }
                    style={rowItemStyle}
                  >
                    <ChecklistCard
                      id={item.id}
                      label={item.text}
                      isCompleted={item.completed}
                      onToggle={toggleItem}
                      textSize={wrap ? wrapTextSize : textSize}
                      iconSize={wrap ? wrapIconSize : iconSize}
                      cardPadding={wrap ? wrapPadding : cardPadding}
                      wrap={wrap}
                      cardGap={cardGap}
                      cardColor={cardColor}
                      cardOpacity={cardOpacity}
                      fontColor={fontColor}
                      lines={lines}
                      first={idx === 0}
                      onEdit={faceEdit ? startEditing : undefined}
                      editing={faceEdit && editingId === item.id}
                      onCommit={commitTask}
                      onCancel={cancelTask}
                      onDelete={deleteTask}
                      links={item.links}
                      onOpenLink={linksOn ? openLink : undefined}
                      linkTitle={linkTitle}
                      onLink={linksOn && faceEdit ? startLink : undefined}
                    />
                  </div>
                ))
              : students.map((student, idx) => (
                  <div
                    key={student.id}
                    role="listitem"
                    aria-current={student.id === currentId ? 'step' : undefined}
                    className={
                      student.id === currentId
                        ? 'rounded-xl ring-[3px] ring-brand-red-primary'
                        : undefined
                    }
                    style={rowItemStyle}
                  >
                    <ChecklistCard
                      id={student.id}
                      label={student.label}
                      isCompleted={completedNames.includes(student.id)}
                      onToggle={toggleItem}
                      textSize={wrap ? wrapTextSize : textSize}
                      iconSize={wrap ? wrapIconSize : iconSize}
                      cardPadding={wrap ? wrapPadding : cardPadding}
                      wrap={wrap}
                      cardGap={cardGap}
                      cardColor={cardColor}
                      cardOpacity={cardOpacity}
                      fontColor={fontColor}
                      lines={lines}
                      first={idx === 0}
                    />
                  </div>
                ))}
          </div>

          <LazyLinkDialog
            isOpen={linkEdit !== null}
            initialText={linkEdit?.text ?? ''}
            initialTarget={linkEdit?.existing?.target}
            onSave={({ text, target }) => saveLink(text, target)}
            onRemove={linkEdit?.existing ? removeLink : undefined}
            onClose={() => setLinkEdit(null)}
          />
          {faceEdit && (
            <button
              type="button"
              {...tourAttr('checklist.add-task', widget.id, widget.type)}
              data-add-task
              onClick={addTask}
              aria-label="Add task"
              title="Add task"
              className={`flex shrink-0 items-center rounded-xl text-brand-blue-primary transition-colors hover:bg-slate-900/5 ${getFontClass()}`}
              style={{
                gap: 'min(10px, 2.5cqmin)',
                margin: 'min(6px, 1.5cqmin) min(12px, 2.5cqmin) 0',
                padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
                minHeight: 44,
              }}
            >
              <Plus
                aria-hidden="true"
                strokeWidth={2.5}
                style={{ width: addIconSize, height: addIconSize }}
              />
              <span
                className="font-bold"
                style={{
                  fontSize: `calc(${addTextSize} * var(--widget-text-scale, 1))`,
                }}
              >
                Add task
              </span>
            </button>
          )}

          {/* Action buttons: fixed footer outside the scroll area, hidden on small cards */}
          {(mode !== 'manual' || items.length > 0) && (
            <div
              className="flex [@container_(max-width:219px)_or_(max-height:199px)]:hidden"
              style={{
                justifyContent: 'center',
                gap: 'min(8px, 1.8cqmin)',
                padding: 'min(6px, 1.5cqmin) min(12px, 2.5cqmin)',
              }}
            >
              <button
                {...tourAttr('checklist.reset-checks', widget.id, widget.type)}
                onClick={resetToday}
                title="Reset Checks"
                className="flex items-center justify-center bg-white border border-slate-200 shadow-xs rounded-xl font-black text-indigo-600 uppercase tracking-wider hover:bg-indigo-50 transition-all active:scale-95 shadow-indigo-500/5"
                style={{
                  ...footerButtonSize,
                }}
              >
                reset checked
              </button>
              {mode === 'manual' && (
                <button
                  {...tourAttr(
                    'checklist.remove-completed',
                    widget.id,
                    widget.type
                  )}
                  onClick={removeCompleted}
                  title="Remove Completed"
                  className="flex items-center justify-center bg-white border border-slate-200 shadow-xs rounded-xl font-black text-rose-500 uppercase tracking-wider hover:bg-rose-50 transition-all active:scale-95"
                  style={{
                    ...footerButtonSize,
                  }}
                >
                  delete checked
                </button>
              )}
            </div>
          )}
        </div>
      }
    />
  );
};

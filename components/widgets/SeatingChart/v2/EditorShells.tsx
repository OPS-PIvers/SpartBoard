import React, { useState } from 'react';
import {
  Armchair,
  Circle,
  Dices,
  LayoutGrid,
  Pencil,
  Printer,
  RectangleHorizontal,
  Redo2,
  Square,
  Undo2,
  User,
  Users,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { ActiveClassChip } from '@/components/common/ActiveClassChip';
import { Modal } from '@/components/common/Modal';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { RoomCanvas, type CanvasMode } from './RoomCanvas';
import { RoomToolsPanel, SeatsPanel, SelectionPanel } from './EditorPanels';
import type { SeatingEditor } from './useSeatingEditor';
import { imageFromTransfer } from './studentPhotos';

export type ShellProps = {
  editor: SeatingEditor;
  onPrint: () => void;
  onOpenRules?: () => void;
};

const MODE_OPTIONS: { value: CanvasMode; label: string }[] = [
  { value: 'view', label: 'View' },
  { value: 'seats', label: 'Seats' },
  { value: 'room', label: 'Room' },
];

/** Keys for the room: arrows nudge, Delete removes, Ctrl+Z undoes. */
export const useRoomKeys = (editor: SeatingEditor) => (e: React.KeyboardEvent) => {
  if (editor.mode === 'seats' && e.key === 'Escape') {
    editor.setActiveStudentId(null);
    return;
  }
  if (editor.mode !== 'room') return;
  const target = e.target as HTMLElement;
  if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
  const mod = e.ctrlKey || e.metaKey;
  const step = e.shiftKey ? 50 : 10;
  const k = e.key;
  let handled = true;
  if (mod && k.toLowerCase() === 'z') (e.shiftKey ? editor.redo : editor.undo)();
  else if (mod && k.toLowerCase() === 'y') editor.redo();
  else if (mod && k.toLowerCase() === 'd') editor.duplicateSelected();
  else if (mod && k.toLowerCase() === 'a')
    editor.setSelectedIds(new Set(editor.furniture.map((f) => f.id)));
  else if (k === 'Delete' || k === 'Backspace') editor.deleteSelected();
  else if (k === 'Escape') editor.setSelectedIds(new Set());
  else if (k === 'ArrowLeft') editor.nudgeSelected(-step, 0);
  else if (k === 'ArrowRight') editor.nudgeSelected(step, 0);
  else if (k === 'ArrowUp') editor.nudgeSelected(0, -step);
  else if (k === 'ArrowDown') editor.nudgeSelected(0, step);
  else if (k.toLowerCase() === 'r' && !mod) editor.rotateSelected(e.shiftKey ? -90 : 90);
  else handled = false;
  if (handled) {
    e.preventDefault();
    e.stopPropagation();
  }
};

/** Pasting a picture while a student is picked saves it as their photo. */
export const usePhotoPaste = (editor: SeatingEditor) => (e: React.ClipboardEvent) => {
  if (editor.mode !== 'seats' || !editor.activeStudentId) return;
  const img = imageFromTransfer(e.clipboardData);
  if (!img) return;
  e.preventDefault();
  void editor.savePhoto(editor.activeStudentId, img);
};

const ClassChip: React.FC<{ editor: SeatingEditor }> = ({ editor }) =>
  editor.rosterMode === 'class' ? (
    <ActiveClassChip
      compact
      className="min-w-0"
      rosterId={editor.widgetRoster.rosterId}
      onSelectRoster={(id) => editor.widgetRoster.selectRoster(id)}
    />
  ) : null;

const UndoRedo: React.FC<{ editor: SeatingEditor }> = ({ editor }) => (
  <div className="flex items-center">
    <IconButton
      icon={<Undo2 className="w-4 h-4" />}
      label="Undo"
      variant="muted"
      size="sm"
      shape="rounded"
      disabled={!editor.canUndo}
      onClick={editor.undo}
    />
    <IconButton
      icon={<Redo2 className="w-4 h-4" />}
      label="Redo"
      variant="muted"
      size="sm"
      shape="rounded"
      disabled={!editor.canRedo}
      onClick={editor.redo}
    />
  </div>
);

const Canvas: React.FC<{
  editor: SeatingEditor;
  className?: string;
  overlay?: React.ComponentProps<typeof RoomCanvas>['overlay'];
  padding?: number;
  mode?: CanvasMode;
}> = ({ editor, className = '', overlay, padding, mode }) => {
  const onKeyDown = useRoomKeys(editor);
  const onPaste = usePhotoPaste(editor);
  const m = mode ?? editor.mode;
  return (
    <div className="relative flex-1 min-w-0 min-h-0 flex" onKeyDown={onKeyDown} onPaste={onPaste}>
      <RoomCanvas
        className={`flex-1 ${className}`}
        ariaLabel="Seating chart room"
        room={editor.room}
        furniture={editor.furniture}
        mode={m}
        occupantsBySeat={editor.occupantsBySeat}
        showPhotos={editor.showPhotos}
        selectedIds={editor.selectedIds}
        onSelect={editor.setSelectedIds}
        onFurnitureChange={(next) => editor.commitRoom(next)}
        highlightSeatId={editor.highlightSeatId}
        activeStudentId={editor.activeStudentId}
        onPickStudent={editor.setActiveStudentId}
        onPlaceStudent={editor.place}
        onPhotoDrop={(id, file) => void editor.savePhoto(id, file)}
        overlay={overlay}
        padding={padding}
      />
      {editor.furniture.length === 0 && m !== 'room' && (
        <div className="absolute inset-0 pointer-events-none">
          <ScaledEmptyState
            icon={LayoutGrid}
            title="No furniture yet"
            subtitle="Open Room to add desks."
          />
        </div>
      )}
    </div>
  );
};

/** A: edit inside the widget, with a docked side panel. */
export const ShellDocked: React.FC<ShellProps> = ({ editor, onPrint, onOpenRules }) => (
  <div className="h-full flex flex-col bg-white">
    <div className="h-12 shrink-0 flex items-center gap-2 px-2 border-b border-slate-200">
      <SegmentedControl
        ariaLabel="Seating chart mode"
        value={editor.mode}
        onChange={editor.setMode}
        options={MODE_OPTIONS}
      />
      {editor.mode === 'room' && <UndoRedo editor={editor} />}
      <div className="ml-auto flex items-center gap-1.5 min-w-0">
        <ClassChip editor={editor} />
        {editor.mode === 'view' && (
          <Button
            variant="primary"
            size="sm"
            textCase="sentence"
            icon={<Dices className="w-4 h-4" />}
            onClick={editor.pickRandom}
          >
            Pick random
          </Button>
        )}
        <IconButton
          icon={<Printer className="w-4 h-4" />}
          label="Print"
          variant="muted"
          size="md"
          shape="rounded"
          onClick={onPrint}
        />
      </div>
    </div>
    <div className="flex-1 min-h-0 flex">
      <Canvas editor={editor} className="bg-slate-100/60" />
      {editor.mode !== 'view' && (
        <aside className="w-64 shrink-0 border-l border-slate-200 bg-white flex flex-col min-h-0">
          {editor.mode === 'room' ? (
            <div className="flex-1 overflow-y-auto pb-4">
              <SelectionPanel editor={editor} />
              <RoomToolsPanel editor={editor} />
            </div>
          ) : (
            <SeatsPanel editor={editor} onOpenRules={onOpenRules} />
          )}
        </aside>
      )}
    </div>
  </div>
);

const FLOAT_ADD = [
  { type: 'desk', label: 'Add desk', icon: Square },
  { type: 'table-rect', label: 'Add table', icon: RectangleHorizontal },
  { type: 'table-round', label: 'Add round table', icon: Circle },
  { type: 'teacher-desk', label: 'Add teacher desk', icon: User },
  { type: 'rug', label: 'Add rug', icon: Armchair },
] as const;

const floatBar =
  'flex items-center gap-1 rounded-xl bg-white/95 border border-slate-200 shadow-lg px-1.5 py-1 backdrop-blur-sm';

/** B: the room fills the widget; tools float over it. */
export const ShellFloating: React.FC<ShellProps> = ({ editor, onPrint, onOpenRules }) => {
  const [listOpen, setListOpen] = useState(true);
  const one =
    editor.selectedIds.size > 0
      ? editor.furniture.filter((f) => editor.selectedIds.has(f.id))
      : [];
  return (
    <div
      className={`h-full relative flex bg-slate-100/60 ${editor.mode === 'seats' && listOpen ? 'pl-64' : ''}`}
    >
      <Canvas
        editor={editor}
        padding={56}
        overlay={({ toScreen }) => {
          if (editor.mode !== 'room' || one.length === 0) return null;
          const top = Math.min(...one.map((f) => f.y));
          const cx =
            (Math.min(...one.map((f) => f.x)) + Math.max(...one.map((f) => f.x + f.width))) / 2;
          const p = toScreen(cx, top);
          return (
            <div
              className={`${floatBar} absolute -translate-x-1/2 -translate-y-full`}
              style={{ left: p.x, top: Math.max(48, p.y - 40) }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <SelectionPanel editor={editor} compact />
            </div>
          );
        }}
      />
      <div className="absolute top-2 left-2 right-2 flex items-start gap-2 pointer-events-none">
        <div className={`${floatBar} pointer-events-auto`}>
          <SegmentedControl
            ariaLabel="Seating chart mode"
            value={editor.mode}
            onChange={editor.setMode}
            options={MODE_OPTIONS}
          />
        </div>
        <div className={`${floatBar} pointer-events-auto ml-auto`}>
          <ClassChip editor={editor} />
          <IconButton
            icon={<Printer className="w-4 h-4" />}
            label="Print"
            variant="muted"
            size="sm"
            shape="rounded"
            onClick={onPrint}
          />
        </div>
      </div>
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
        {editor.mode === 'view' && (
          <div className={floatBar}>
            <Button
              variant="primary"
              size="sm"
              textCase="sentence"
              icon={<Dices className="w-4 h-4" />}
              onClick={editor.pickRandom}
            >
              Pick random
            </Button>
          </div>
        )}
        {editor.mode === 'room' && (
          <div className={floatBar}>
            {FLOAT_ADD.map((b) => (
              <IconButton
                key={b.type}
                icon={<b.icon className="w-4 h-4" />}
                label={b.label}
                variant="muted"
                size="md"
                shape="rounded"
                onClick={() => editor.addPiece(b.type)}
              />
            ))}
            <span className="w-px h-6 bg-slate-200 mx-1" />
            <UndoRedo editor={editor} />
          </div>
        )}
        {editor.mode === 'seats' && (
          <div className={floatBar}>
            <Button variant="quiet" size="sm" textCase="sentence" onClick={editor.fillEmptySeats}>
              Fill seats
            </Button>
            <Button variant="quiet" size="sm" textCase="sentence" onClick={() => void editor.shuffleAll()}>
              Shuffle
            </Button>
            {onOpenRules && (
              <Button variant="quiet" size="sm" textCase="sentence" onClick={onOpenRules}>
                Rules
              </Button>
            )}
            <span className="w-px h-6 bg-slate-200 mx-1" />
            <IconButton
              icon={<Users className="w-4 h-4" />}
              label={listOpen ? 'Hide students' : 'Show students'}
              variant="muted"
              size="sm"
              shape="rounded"
              active={listOpen}
              onClick={() => setListOpen((v) => !v)}
            />
          </div>
        )}
      </div>
      {editor.mode === 'seats' && listOpen && (
        <aside className="absolute left-2 top-14 bottom-16 w-60 rounded-xl bg-white/95 border border-slate-200 shadow-lg flex flex-col min-h-0 overflow-hidden">
          <SeatsPanel editor={editor} onOpenRules={onOpenRules} />
        </aside>
      )}
    </div>
  );
};

/** C: the widget shows the chart; editing opens a full-screen editor. */
export const ShellFullEditor: React.FC<ShellProps> = ({ editor, onPrint, onOpenRules }) => {
  const [open, setOpen] = useState(false);
  const editMode: CanvasMode = editor.mode === 'view' ? 'seats' : editor.mode;
  return (
    <div className="h-full flex flex-col bg-white">
      <div className="h-11 shrink-0 flex items-center gap-1.5 px-2 border-b border-slate-200">
        <ClassChip editor={editor} />
        <div className="ml-auto flex items-center gap-1.5">
          <Button
            variant="primary"
            size="sm"
            textCase="sentence"
            icon={<Dices className="w-4 h-4" />}
            onClick={editor.pickRandom}
          >
            Pick random
          </Button>
          <IconButton
            icon={<Printer className="w-4 h-4" />}
            label="Print"
            variant="muted"
            size="md"
            shape="rounded"
            onClick={onPrint}
          />
          <Button
            variant="outline"
            size="sm"
            textCase="sentence"
            icon={<Pencil className="w-3.5 h-3.5" />}
            onClick={() => {
              editor.setMode('seats');
              setOpen(true);
            }}
          >
            Edit
          </Button>
        </div>
      </div>
      <Canvas editor={editor} mode="view" className="bg-slate-100/60" />
      <Modal
        isOpen={open}
        onClose={() => {
          setOpen(false);
          editor.setMode('view');
        }}
        variant="bare"
        maxWidth="max-w-[1400px]"
        className="h-[92vh] w-[96vw]"
        ariaLabel="Edit seating chart"
      >
        <div className="h-full flex flex-col rounded-2xl overflow-hidden bg-white">
          <div className="h-14 shrink-0 flex items-center gap-3 px-4 border-b border-slate-200">
            <h2 className="text-base font-bold text-slate-800">Edit seating chart</h2>
            <SegmentedControl
              ariaLabel="Edit"
              value={editMode}
              onChange={editor.setMode}
              options={MODE_OPTIONS.filter((o) => o.value !== 'view')}
            />
            {editMode === 'room' && <UndoRedo editor={editor} />}
            <div className="ml-auto flex items-center gap-2">
              <ClassChip editor={editor} />
              <Button
                variant="primary"
                size="sm"
                textCase="sentence"
                onClick={() => {
                  setOpen(false);
                  editor.setMode('view');
                }}
              >
                Done
              </Button>
            </div>
          </div>
          <div className="flex-1 min-h-0 flex">
            <aside className="w-72 shrink-0 border-r border-slate-200 flex flex-col min-h-0">
              {editMode === 'room' ? (
                <div className="flex-1 overflow-y-auto pb-4">
                  <RoomToolsPanel editor={editor} />
                </div>
              ) : (
                <SeatsPanel editor={editor} onOpenRules={onOpenRules} />
              )}
            </aside>
            <Canvas editor={editor} mode={editMode} className="bg-slate-100/60" padding={28} />
            {editMode === 'room' && editor.selectedIds.size > 0 && (
              <aside className="w-64 shrink-0 border-l border-slate-200 overflow-y-auto pb-4">
                <SelectionPanel editor={editor} />
              </aside>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};

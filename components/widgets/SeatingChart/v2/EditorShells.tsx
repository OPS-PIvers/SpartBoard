import React from 'react';
import { Dices, LayoutGrid, Printer, Redo2, Undo2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { Select } from '@/components/common/Select';
import { useDashboard } from '@/context/useDashboard';
import {
  useWidgetAccent,
  widgetAccentVars,
} from '@/components/common/widgetAccentContext';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { RoomCanvas, type CanvasMode } from './RoomCanvas';
import {
  PieceActions,
  RoomToolsPanel,
  SeatsPanel,
  SelectionPanel,
} from './EditorPanels';
import type { SeatingEditor } from './useSeatingEditor';
import { usePhotoPaste, useRoomKeys } from './editorKeys';

const SC = 'seating-chart';

export type ShellProps = {
  editor: SeatingEditor;
  onPrint: (everyClass: boolean) => void;
  onOpenRules?: () => void;
};

const MODE_OPTIONS: { value: CanvasMode; label: string }[] = [
  { value: 'view', label: 'View' },
  { value: 'seats', label: 'Seats' },
  { value: 'room', label: 'Room' },
];

const ClassChip: React.FC<{ editor: SeatingEditor }> = ({ editor }) => {
  const { rosters } = useDashboard();
  const rosterId = editor.widgetRoster.rosterId;
  const known = rosters.some((r) => r.id === rosterId);
  return (
    <Select
      aria-label="Class"
      size="sm"
      look="glass"
      className="min-w-0 max-w-56"
      value={known && rosterId ? rosterId : ''}
      placeholder={known ? undefined : 'Select class'}
      onChange={(id) => {
        if (!id) return;
        // An older typed list of names is dropped once a class is picked.
        const typed = editor.config.rosterMode === 'custom';
        editor.widgetRoster.selectRoster(
          id,
          typed ? { rosterMode: 'class', names: '' } : {}
        );
      }}
      options={rosters.map((r) => ({ value: r.id, label: r.name }))}
      anchor={tourAttr(
        known ? 'seating.class-chip' : 'seating.select-class',
        editor.widget.id,
        SC
      )}
    />
  );
};

const UndoRedo: React.FC<{ editor: SeatingEditor }> = ({ editor }) => (
  <div className="flex items-center">
    <IconButton
      icon={<Undo2 className="w-4 h-4" />}
      label="Undo"
      variant="on-dark"
      size="sm"
      shape="rounded"
      disabled={!editor.canUndo}
      onClick={editor.undo}
      {...tourAttr('seating.undo', editor.widget.id, SC)}
    />
    <IconButton
      icon={<Redo2 className="w-4 h-4" />}
      label="Redo"
      variant="on-dark"
      size="sm"
      shape="rounded"
      disabled={!editor.canRedo}
      onClick={editor.redo}
      {...tourAttr('seating.redo', editor.widget.id, SC)}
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
    <div
      className="relative flex-1 min-w-0 min-h-0 flex"
      onKeyDown={onKeyDown}
      onPaste={onPaste}
    >
      <RoomCanvas
        className={`flex-1 ${className}`}
        ariaLabel="Seating chart room"
        room={editor.room}
        furniture={editor.furniture}
        mode={m}
        frontSide={editor.frontSide}
        occupantsBySeat={editor.occupantsBySeat}
        showPhotos={editor.showPhotos}
        selectedIds={editor.selectedIds}
        onSelect={editor.setSelectedIds}
        onFurnitureChange={(next) => editor.commitRoom(next)}
        onRoomResize={editor.setRoomSize}
        selectionToolbar={<PieceActions editor={editor} />}
        widgetId={editor.widget.id}
        highlightSeatId={editor.highlightSeatId}
        pickedStudentId={editor.pickedStudentId}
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

/** Edits inside the widget, with a side panel for Seats and Room. */
export const ShellDocked: React.FC<ShellProps> = ({
  editor,
  onPrint,
  onOpenRules,
}) => {
  const accent = useWidgetAccent();
  return (
    <div
      className="h-full flex flex-col bg-white"
      style={accent ? widgetAccentVars(accent) : undefined}
    >
      <div className="h-12 shrink-0 flex items-center gap-2 pl-2 pr-6 bg-brand-blue-primary">
        <SegmentedControl
          tone="onDark"
          ariaLabel="Seating chart mode"
          value={editor.mode}
          onChange={editor.setMode}
          options={MODE_OPTIONS.map((o) => ({
            ...o,
            anchor: tourFieldAttr('seating.mode', SC, o.value),
          }))}
        />
        {editor.mode === 'room' && <UndoRedo editor={editor} />}
        <div className="ml-auto flex items-center gap-1.5 min-w-0">
          <ClassChip editor={editor} />
          {editor.mode === 'view' && (
            <Button
              className="shrink-0 whitespace-nowrap border-transparent! text-brand-blue-primary! hover:bg-white/90!"
              variant="outline"
              size="sm"
              textCase="sentence"
              icon={<Dices className="w-4 h-4" />}
              onClick={editor.pickRandom}
              {...tourAttr('seating.pick-random', editor.widget.id, SC)}
            >
              Pick random
            </Button>
          )}
          {editor.otherSeatedClasses.length > 0 ? (
            <OverflowMenu
              ariaLabel="Print"
              triggerIcon={Printer}
              triggerTitle="Print"
              triggerClassName="rounded-xl p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
              triggerAnchor={tourAttr('seating.print', editor.widget.id, SC)}
              items={[
                {
                  label: 'Print this class',
                  onClick: () => onPrint(false),
                  anchor: tourFieldAttr('seating.print-option', SC, 'class'),
                },
                {
                  label: 'Print every class',
                  onClick: () => onPrint(true),
                  anchor: tourFieldAttr('seating.print-option', SC, 'every'),
                },
              ]}
            />
          ) : (
            <IconButton
              icon={<Printer className="w-4 h-4" />}
              label="Print"
              variant="on-dark"
              size="md"
              shape="rounded"
              onClick={() => onPrint(false)}
              {...tourAttr('seating.print', editor.widget.id, SC)}
            />
          )}
        </div>
      </div>
      <div className="flex-1 min-h-0 flex">
        <Canvas editor={editor} className="bg-slate-100/60" />
        {editor.mode !== 'view' && (
          <aside className="w-64 shrink-0 border-l border-brand-blue-primary/20 bg-brand-blue-lighter/40 flex flex-col min-h-0">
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
};

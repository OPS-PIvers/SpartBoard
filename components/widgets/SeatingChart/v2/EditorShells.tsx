import React from 'react';
import { LayoutGrid } from 'lucide-react';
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
import { EditorTopBar } from './EditorTopBar';

export type ShellProps = {
  editor: SeatingEditor;
  onPrint: (everyClass: boolean) => void;
  onOpenRules?: () => void;
};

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
      <EditorTopBar editor={editor} onPrint={onPrint} />
      <div className="flex-1 min-h-0 flex">
        <Canvas editor={editor} className="bg-slate-100/60" />
        {editor.mode !== 'view' && (
          <aside className="w-64 max-w-full shrink-0 border-l border-brand-blue-primary/20 bg-brand-blue-lighter/40 flex flex-col min-h-0">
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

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
import { FULL_BAR_MIN_WIDTH, useElementWidth } from './useElementWidth';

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
  keepsMinHeight?: boolean;
}> = ({
  editor,
  className = '',
  overlay,
  padding,
  mode,
  keepsMinHeight = false,
}) => {
  const onKeyDown = useRoomKeys(editor);
  const onPaste = usePhotoPaste(editor);
  const m = mode ?? editor.mode;
  return (
    <div
      className={`relative flex-1 min-w-0 flex ${keepsMinHeight ? 'min-h-12' : 'min-h-0'}`}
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
  const { ref, width } = useElementWidth();
  const stacked = width !== null && width < FULL_BAR_MIN_WIDTH;
  const sidePanelOpen = editor.mode !== 'view';
  return (
    <div
      ref={ref}
      className="h-full flex flex-col bg-white"
      style={accent ? widgetAccentVars(accent) : undefined}
    >
      <EditorTopBar editor={editor} onPrint={onPrint} />
      <div className={`flex-1 min-h-0 flex ${stacked ? 'flex-col' : ''}`}>
        <Canvas
          editor={editor}
          className="bg-slate-100/60"
          keepsMinHeight={stacked && sidePanelOpen}
        />
        {sidePanelOpen && (
          <aside
            className={`border-brand-blue-primary/20 bg-brand-blue-lighter/40 flex flex-col min-h-0 ${stacked ? 'w-full basis-1/2 border-t' : 'w-64 shrink-0 border-l'}`}
          >
            {editor.mode === 'room' ? (
              <div className="flex-1 overflow-y-auto pb-4">
                <SelectionPanel editor={editor} />
                <RoomToolsPanel editor={editor} />
              </div>
            ) : (
              <div
                className={
                  stacked
                    ? 'flex-1 min-h-0 overflow-y-auto'
                    : 'flex-1 min-h-0 flex flex-col'
                }
              >
                <SeatsPanel editor={editor} onOpenRules={onOpenRules} />
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
};

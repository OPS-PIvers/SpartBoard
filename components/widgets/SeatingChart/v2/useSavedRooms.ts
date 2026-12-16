import { useLayoutEffect, useRef } from 'react';
import type { SavedSeatingRoom, SeatingChartConfig } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import type { SeatingEditor } from './useSeatingEditor';

/** Most rooms a teacher can keep; older ones must be deleted first. */
export const MAX_SAVED_ROOMS = 30;

/** Rooms saved to the teacher's account, so any board or class can reuse them. */
export function useSavedRooms(editor: SeatingEditor) {
  const { savedWidgetPresets, saveWidgetPreset } = useAuth();
  const { addToast } = useDashboard();
  const { showConfirm, showPrompt } = useDialog();
  const rooms: SavedSeatingRoom[] =
    (
      savedWidgetPresets['seating-chart'] as
        Partial<SeatingChartConfig> | undefined
    )?.savedRooms ?? [];
  // Read after a dialog closes, so a save or delete made meanwhile is not lost.
  const roomsRef = useRef(rooms);
  useLayoutEffect(() => {
    roomsRef.current = rooms;
  });
  const write = (next: SavedSeatingRoom[]) => {
    roomsRef.current = next;
    saveWidgetPreset('seating-chart', { savedRooms: next });
  };

  const save = async () => {
    if (editor.furniture.length === 0) {
      addToast('Add furniture first.', 'info');
      return;
    }
    if (roomsRef.current.length >= MAX_SAVED_ROOMS) {
      addToast(
        `You can keep ${MAX_SAVED_ROOMS} rooms. Delete one first.`,
        'info'
      );
      return;
    }
    const name = (
      await showPrompt('Name this room.', {
        title: 'Save room',
        placeholder: 'Room 204',
        confirmLabel: 'Save',
      })
    )?.trim();
    if (!name) return;
    write([
      ...roomsRef.current,
      {
        id: crypto.randomUUID(),
        name: name.slice(0, 60),
        room: editor.room,
        frontSide: editor.frontSide,
        furniture: editor.furniture,
        savedAt: Date.now(),
      },
    ]);
    addToast(`${name} is saved.`, 'success');
  };

  const remove = async (saved: SavedSeatingRoom) => {
    const ok = await showConfirm(
      'Boards that use this room keep their furniture.',
      {
        title: `Delete ${saved.name}`,
        confirmLabel: 'Delete',
        variant: 'danger',
      }
    );
    if (!ok) return;
    write(roomsRef.current.filter((r) => r.id !== saved.id));
  };

  return { rooms, save, remove, use: editor.loadRoom };
}

import type React from 'react';
import type { SeatingEditor } from './useSeatingEditor';
import { imageFromTransfer } from '@/components/studentPhotos/photoUtils';

/** Keys for the room: arrows nudge, Delete removes, Ctrl+Z undoes. */
export const useRoomKeys =
  (editor: SeatingEditor) => (e: React.KeyboardEvent) => {
    if (editor.mode === 'seats' && e.key === 'Escape') {
      editor.setActiveStudentId(null);
      return;
    }
    if (editor.mode !== 'room') return;
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]'))
      return;
    const mod = e.ctrlKey || e.metaKey;
    const step = e.shiftKey ? 50 : 10;
    const k = e.key;
    let handled = true;
    if (mod && k.toLowerCase() === 'z')
      (e.shiftKey ? editor.redo : editor.undo)();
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
    else if (k.toLowerCase() === 'r' && !mod)
      editor.rotateSelected(e.shiftKey ? -90 : 90);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

/** Pasting a picture while a student is picked saves it as their photo. */
export const usePhotoPaste =
  (editor: SeatingEditor) => (e: React.ClipboardEvent) => {
    if (
      editor.mode !== 'seats' ||
      !editor.activeStudentId ||
      !editor.showPhotos
    )
      return;
    const img = imageFromTransfer(e.clipboardData);
    if (!img) return;
    e.preventDefault();
    void editor.savePhoto(editor.activeStudentId, img);
  };

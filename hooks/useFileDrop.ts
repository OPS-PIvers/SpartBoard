import { useRef, useState } from 'react';
import type { DragEvent, DragEventHandler } from 'react';

export interface FileDrop {
  dragging: boolean;
  dropProps: {
    onDragEnter: DragEventHandler;
    onDragOver: DragEventHandler;
    onDragLeave: DragEventHandler;
    onDrop: DragEventHandler;
  };
}

const hasFiles = (e: DragEvent): boolean =>
  Array.from(e.dataTransfer?.types ?? []).includes('Files');

export function useFileDrop(
  onFile: (file: File) => void,
  disabled = false
): FileDrop {
  return useFilesDrop((files) => onFile(files[0]), disabled);
}

export function useFilesDrop(
  onFiles: (files: File[]) => void,
  disabled = false
): FileDrop {
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);

  return {
    dragging,
    dropProps: {
      onDragEnter: (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (disabled) return;
        depth.current += 1;
        setDragging(true);
      },
      onDragOver: (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      },
      onDragLeave: (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      },
      onDrop: (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        depth.current = 0;
        setDragging(false);
        if (disabled) return;
        const files = Array.from(e.dataTransfer.files ?? []);
        if (files.length > 0) onFiles(files);
      },
    },
  };
}

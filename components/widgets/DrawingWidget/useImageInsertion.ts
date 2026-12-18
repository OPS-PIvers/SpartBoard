import { useCallback, useRef } from 'react';
import { useAuth } from '@/context/useAuth';
import { useStorage } from '@/hooks/useStorage';
import { useImageUpload } from '@/hooks/useImageUpload';
import type { Point } from '@/types';

export interface ImageInsertionResult {
  src: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface UseImageInsertionOptions {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  onImageReady: (result: ImageInsertionResult) => void;
  clientToPage?: (clientX: number, clientY: number) => Point | null;
  getVisibleArea?: () => {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

interface UseImageInsertionResult {
  openPicker: () => void;
  fileInputProps: {
    ref: React.RefObject<HTMLInputElement | null>;
    type: 'file';
    accept: 'image/*';
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    className: 'hidden';
    'aria-hidden': true;
    tabIndex: -1;
  };
  handlePaste: (e: React.ClipboardEvent) => void;
  handleNativePaste: (e: ClipboardEvent) => void;
  handleDrop: (e: React.DragEvent) => void;
  handleDragOver: (e: React.DragEvent) => void;
  isUploading: boolean;
  pickerUpload: (file: File) => Promise<string | null>;
}

const INSERT_MAX_FRACTION = 0.5;

export const INSERT_MAX_BYTES = 25 * 1024 * 1024;

const readNaturalSize = (
  file: File
): Promise<{ width: number; height: number } | null> => {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
};

const computeGeometry = (
  natural: { width: number; height: number } | null,
  canvasWidth: number,
  canvasHeight: number,
  focal: { x: number; y: number } | null,
  origin: Point = { x: 0, y: 0 }
): Pick<ImageInsertionResult, 'x' | 'y' | 'w' | 'h'> => {
  const nw = natural?.width && natural.width > 0 ? natural.width : 200;
  const nh = natural?.height && natural.height > 0 ? natural.height : 200;

  const maxW = Math.max(1, canvasWidth * INSERT_MAX_FRACTION);
  const maxH = Math.max(1, canvasHeight * INSERT_MAX_FRACTION);
  const scale = Math.min(1, maxW / nw, maxH / nh);
  const w = nw * scale;
  const h = nh * scale;

  const cx = focal?.x ?? origin.x + canvasWidth / 2;
  const cy = focal?.y ?? origin.y + canvasHeight / 2;
  return {
    x: cx - w / 2,
    y: cy - h / 2,
    w,
    h,
  };
};

const pageToCanvas = (
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number
): { x: number; y: number } | null => {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
};

export const useImageInsertion = ({
  canvasRef,
  onImageReady,
  clientToPage,
  getVisibleArea,
}: UseImageInsertionOptions): UseImageInsertionResult => {
  const { user } = useAuth();
  const { uploadDisplayImage } = useStorage();
  const { processAndUploadImage, uploading } = useImageUpload({
    uploadFn: async (file: File) => {
      if (!user) return null;
      return uploadDisplayImage(user.uid, file);
    },
  });

  const fileInputRef = useRef<HTMLInputElement>(null);

  const ingestFile = useCallback(
    async (
      file: File,
      focal: { x: number; y: number } | null
    ): Promise<string | null> => {
      if (!file.type.startsWith('image/')) return null;
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const area = getVisibleArea?.();
      const canvasW = Math.min(area?.width ?? canvas.width, canvas.width);
      const canvasH = Math.min(area?.height ?? canvas.height, canvas.height);

      const [natural, url] = await Promise.all([
        readNaturalSize(file),
        processAndUploadImage(file, { skipProcessing: true }),
      ]);
      if (!url) return null;

      const geom = computeGeometry(
        natural,
        canvasW,
        canvasH,
        focal,
        area
          ? {
              x: area.x + (area.width - canvasW) / 2,
              y: area.y + (area.height - canvasH) / 2,
            }
          : undefined
      );
      onImageReady({ src: url, ...geom });
      return url;
    },
    [canvasRef, onImageReady, processAndUploadImage, getVisibleArea]
  );

  const openPicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      void ingestFile(file, null);
    },
    [ingestFile]
  );

  const ingestFromClipboard = useCallback(
    (
      clipboardData: DataTransfer | null,
      target: EventTarget | null
    ): boolean => {
      if (
        target instanceof Element &&
        target.closest('[data-image-picker-panel]')
      ) {
        return false;
      }
      const items = clipboardData?.items;
      if (!items) return false;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          void ingestFile(file, null);
          return true;
        }
      }
      return false;
    },
    [ingestFile]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (ingestFromClipboard(e.clipboardData, e.target)) {
        e.preventDefault();
      }
    },
    [ingestFromClipboard]
  );

  const handleNativePaste = useCallback(
    (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (ingestFromClipboard(e.clipboardData, e.target)) {
        e.preventDefault();
        e.stopImmediatePropagation?.();
      }
    },
    [ingestFromClipboard]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      if (e.defaultPrevented) return;
      const file = e.dataTransfer?.files?.[0];
      if (!file || !file.type.startsWith('image/')) return;
      e.preventDefault();
      const canvas = canvasRef.current;
      const focal = clientToPage
        ? clientToPage(e.clientX, e.clientY)
        : canvas
          ? pageToCanvas(canvas, e.clientX, e.clientY)
          : null;
      void ingestFile(file, focal);
    },
    [canvasRef, ingestFile, clientToPage]
  );

  return {
    openPicker,
    fileInputProps: {
      ref: fileInputRef,
      type: 'file',
      accept: 'image/*',
      onChange: handleFileInputChange,
      className: 'hidden',
      'aria-hidden': true,
      tabIndex: -1,
    },
    handlePaste,
    handleNativePaste,
    handleDrop,
    handleDragOver,
    isUploading: uploading,
    pickerUpload: (file: File) => ingestFile(file, null),
  };
};

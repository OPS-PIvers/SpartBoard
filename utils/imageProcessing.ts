import { WorkerMessage, TrimResult, FloodFillResult } from './imageWorker';
import { IMGLY_BG_PUBLIC_PATH } from './selfHostedAssets';

const runInWorker = <T>(message: WorkerMessage): Promise<T> => {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./imageWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (e: MessageEvent<T>) => {
      resolve(e.data);
      worker.terminate();
    };

    worker.onerror = (err) => {
      reject(new Error(err.message || 'Worker error'));
      worker.terminate();
    };

    worker.postMessage(message);
  });
};

export const trimImageWhitespace = (dataUrl: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        reject(new Error('Could not get canvas context'));
        return;
      }

      try {
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const result = await runInWorker<TrimResult>({
          type: 'trim',
          imageData: imageData.data,
          width: canvas.width,
          height: canvas.height,
        });

        if (
          !result.found ||
          result.width === undefined ||
          result.height === undefined ||
          result.minX === undefined ||
          result.minY === undefined
        ) {
          resolve(dataUrl);
          return;
        }

        const trimmedCanvas = document.createElement('canvas');
        trimmedCanvas.width = result.width;
        trimmedCanvas.height = result.height;
        const trimmedCtx = trimmedCanvas.getContext('2d');
        if (!trimmedCtx) {
          reject(new Error('Could not get trimmed canvas context'));
          return;
        }

        trimmedCtx.drawImage(
          canvas,
          result.minX,
          result.minY,
          result.width,
          result.height,
          0,
          0,
          result.width,
          result.height
        );

        resolve(trimmedCanvas.toDataURL('image/png'));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    img.onerror = () => reject(new Error('Image failed to load'));
    img.src = dataUrl;
  });
};

export const removeBackground = async (dataUrl: string): Promise<string> => {
  try {
    const { removeBackground: imglyRemoveBackground } =
      await import('@imgly/background-removal');
    const blob = await imglyRemoveBackground(dataUrl, {
      publicPath: new URL(IMGLY_BG_PUBLIC_PATH, window.location.origin).href,
      progress: (key: string, current: number, total: number) => {
        if (current === total) {
          console.warn(`Background removal complete: ${key}`);
        }
      },
    });

    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('FileReader error'));
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    console.error(
      'Failed to remove background with @imgly/background-removal, falling back to flood fill',
      error
    );
    return removeBackgroundFloodFill(dataUrl);
  }
};

export const removeBackgroundFloodFill = (
  dataUrl: string,
  tolerance = 20
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        reject(new Error('Could not get canvas context'));
        return;
      }

      try {
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const result = await runInWorker<FloodFillResult>({
          type: 'floodFill',
          imageData: imageData.data,
          width: canvas.width,
          height: canvas.height,
          tolerance,
        });

        ctx.putImageData(
          new ImageData(
            Uint8ClampedArray.from(result.imageData),
            canvas.width,
            canvas.height
          ),
          0,
          0
        );
        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    img.onerror = () => reject(new Error('Image failed to load'));
    img.src = dataUrl;
  });
};

export const getImageDimensionsFromFile = (
  file: File
): Promise<{ width: number; height: number }> => {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image failed to load'));
    };
    img.src = url;
  });
};

export const computeWidgetSizeForImage = (
  dimensions: { width: number; height: number },
  options: { maxDim?: number; minDim?: number } = {}
): { w: number; h: number } => {
  const maxDim = options.maxDim ?? 500;
  const minDim = options.minDim ?? 100;

  const { width, height } = dimensions;
  if (!width || !height) return { w: maxDim, h: maxDim };

  const aspectRatio = width / height;

  let w: number;
  let h: number;
  if (aspectRatio >= 1) {
    w = Math.min(maxDim, width);
    h = w / aspectRatio;
  } else {
    h = Math.min(maxDim, height);
    w = h * aspectRatio;
  }

  if (w < minDim) {
    w = minDim;
    h = w / aspectRatio;
  }
  if (h < minDim) {
    h = minDim;
    w = h * aspectRatio;
  }

  w = Math.min(w, maxDim);
  h = Math.min(h, maxDim);

  return { w: Math.round(w), h: Math.round(h) };
};

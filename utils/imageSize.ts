export interface ImageSize {
  width: number;
  height: number;
}

export function storedImageSize(source: {
  width?: number;
  height?: number;
}): ImageSize | undefined {
  const { width, height } = source;
  if (!width || !height || width <= 0 || height <= 0) return undefined;
  return { width, height };
}

export async function blobImageSize(
  blob: Blob
): Promise<ImageSize | undefined> {
  if (typeof createImageBitmap !== 'function') return undefined;
  try {
    const bitmap = await createImageBitmap(blob);
    const size = storedImageSize(bitmap);
    bitmap.close();
    return size;
  } catch {
    return undefined;
  }
}

export function urlImageSize(url: string): Promise<ImageSize | undefined> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve(
        storedImageSize({
          width: img.naturalWidth,
          height: img.naturalHeight,
        })
      );
    img.onerror = () => resolve(undefined);
    img.src = url;
  });
}

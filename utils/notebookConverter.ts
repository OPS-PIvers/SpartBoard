import JSZip from 'jszip';
import { NotebookObjectLink, NotebookSection } from '@/types';
import {
  PAGE_SVG_RE,
  imageSubtype,
  imageHrefRegex,
  ensureSvgNamespaces,
  buildImageLookup,
  extractShortcutLinks,
  resolveImageKey,
  resolvePageOrder,
  svgDimensions,
} from './smartNotebook';
import { normalizeHiddenPages } from './notebookPages';

export type ImageOptimizer = (
  bytes: Uint8Array,
  mime: string,
  maxEdge: number,
  quality: number
) => Promise<string>;

export interface ConvertOptions {
  maxEdge?: number;
  quality?: number;
  optimizeImage?: ImageOptimizer;
  onProgress?: (done: number, total: number) => void;
  hiddenPages?: number[];
}

export interface ConvertResult {
  blob: Blob;
  fileName: string;
  title: string;
  pageCount: number;
  sectionCount: number;
  bytesBefore: number;
  bytesAfter: number;
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () =>
      reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });

export const canvasOptimizeImage: ImageOptimizer = async (
  bytes,
  mime,
  maxEdge,
  quality
) => {
  const srcBlob = new Blob([bytes as BlobPart], { type: mime });
  try {
    const bitmap = await createImageBitmap(srcBlob);
    let { width, height } = bitmap;
    const longest = Math.max(width, height);
    if (maxEdge > 0 && longest > maxEdge) {
      const scale = maxEdge / longest;
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return blobToDataUrl(srcBlob);
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const webp = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', quality)
    );
    if (webp && webp.size < bytes.byteLength) {
      return blobToDataUrl(webp);
    }
    return blobToDataUrl(srcBlob);
  } catch {
    return blobToDataUrl(srcBlob);
  }
};

const stripExtension = (name: string): string =>
  name.replace(/\.[^./\\]+$/, '');

export const convertNotebookToBundle = async (
  file: File,
  options: ConvertOptions = {}
): Promise<ConvertResult> => {
  const maxEdge = options.maxEdge ?? 1600;
  const quality = options.quality ?? 0.82;
  const optimizeImage = options.optimizeImage ?? canvasOptimizeImage;

  const zip = new JSZip();
  await zip.loadAsync(file);

  const pageNames: string[] = [];
  zip.forEach((relativePath, entry) => {
    if (!entry.dir && PAGE_SVG_RE.test(relativePath))
      pageNames.push(relativePath);
  });
  if (pageNames.length === 0) {
    throw new Error('No SMART Notebook pages found in this file.');
  }

  const plan = await resolvePageOrder(zip, pageNames);
  const imageLookup = buildImageLookup(zip);
  const uriCache = new Map<string, string>();

  const out = new JSZip();
  const manifestPages: { file: string; width: number; height: number }[] = [];
  const filenameToIndex = new Map<string, number>();
  plan.order.forEach((name, i) => filenameToIndex.set(name, i));
  const collectedLinks: NotebookObjectLink[] = [];

  for (let index = 0; index < plan.order.length; index++) {
    const entry = zip.file(plan.order[index]);
    if (!entry) {
      console.warn(
        `smart→spart: page "${plan.order[index]}" is referenced but missing from the archive; skipping.`
      );
      continue;
    }
    let svgText = await entry.async('string');

    const hrefs = new Set<string>();
    for (const match of svgText.matchAll(imageHrefRegex())) hrefs.add(match[2]);

    const uriByHref = new Map<string, string>();
    for (const href of hrefs) {
      const key = resolveImageKey(href, imageLookup);
      if (!key) continue;
      let uri = uriCache.get(key);
      if (!uri) {
        const name = imageLookup.get(key);
        const imgEntry = name ? zip.file(name) : null;
        if (!imgEntry) continue;
        const bytes = await imgEntry.async('uint8array');
        uri = await optimizeImage(
          bytes,
          `image/${imageSubtype(key)}`,
          maxEdge,
          quality
        );
        uriCache.set(key, uri);
      }
      uriByHref.set(href, uri);
    }

    svgText = svgText.replace(
      imageHrefRegex(),
      (full, attr: string, href: string) => {
        const uri = uriByHref.get(href);
        return uri ? `${attr}="${uri}"` : full;
      }
    );
    svgText = ensureSvgNamespaces(svgText);

    const { width, height } = svgDimensions(svgText);

    const extraction = extractShortcutLinks(svgText, index, { width, height });
    svgText = extraction.svg;
    for (const link of extraction.links) {
      const targetPage = filenameToIndex.get(link.targetFile);
      if (targetPage === undefined) {
        console.warn(
          `smart→spart: shortcut on page ${index} targets "${link.targetFile}" which is not in the page order; dropping link.`
        );
        continue;
      }
      if (targetPage === index) continue;
      collectedLinks.push({
        id: link.objectId,
        objectId: link.objectId,
        sourcePage: link.sourcePage,
        targetPage,
        xFrac: link.xFrac,
        yFrac: link.yFrac,
        wFrac: link.wFrac,
        hFrac: link.hFrac,
      });
    }

    const outName = `pages/${index}.svg`;
    out.file(outName, svgText);
    manifestPages.push({ file: outName, width, height });

    options.onProgress?.(index + 1, plan.order.length);
  }

  const hiddenPages = normalizeHiddenPages(
    options.hiddenPages,
    manifestPages.length
  );
  const title = stripExtension(file.name);
  const sections: NotebookSection[] = plan.sections;
  out.file(
    'manifest.json',
    JSON.stringify(
      {
        version: 1,
        title,
        pageCount: manifestPages.length,
        pages: manifestPages,
        sections,
        ...(collectedLinks.length > 0 ? { objectLinks: collectedLinks } : {}),
        ...(hiddenPages.length > 0 ? { hiddenPages } : {}),
      },
      null,
      2
    )
  );

  const blob = await out.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
  });

  return {
    blob,
    fileName: `${title}.spartnb`,
    title,
    pageCount: manifestPages.length,
    sectionCount: sections.length,
    bytesBefore: file.size,
    bytesAfter: blob.size,
  };
};

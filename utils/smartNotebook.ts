import JSZip from 'jszip';
import { NotebookSection, NotebookObjectLink } from '@/types';

export const PAGE_SVG_RE = /^page\d+\.svg$/i;

const PAGE_NUM_RE = /(\d+)/;
export const pageNumber = (name: string): number =>
  parseInt(name.match(PAGE_NUM_RE)?.[0] ?? '0', 10);

export const extensionOf = (name: string): string => {
  const lower = name.toLowerCase();
  if (lower.endsWith('.svg')) return 'svg';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'jpg';
  if (lower.endsWith('.gif')) return 'gif';
  if (lower.endsWith('.webp')) return 'webp';
  return 'png';
};

export const imageSubtype = (name: string): string => {
  const ext = extensionOf(name);
  if (ext === 'jpg') return 'jpeg';
  return ext;
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

export const ensureSvgNamespaces = (svgText: string): string => {
  const match = /<svg\b/.exec(svgText);
  if (!match) return svgText;
  const tagEnd = svgText.indexOf('>', match.index);
  if (tagEnd === -1) return svgText;
  const head = svgText.slice(match.index, tagEnd);
  let additions = '';
  if (!head.includes('xmlns=')) additions += ` xmlns="${SVG_NS}"`;
  if (!head.includes('xmlns:xlink=') && svgText.includes('xlink:')) {
    additions += ` xmlns:xlink="${XLINK_NS}"`;
  }
  if (!additions) return svgText;
  const insertAt = match.index + '<svg'.length;
  return svgText.slice(0, insertAt) + additions + svgText.slice(insertAt);
};

export const imageHrefRegex = (): RegExp =>
  /(\bxlink:href|\bhref)\s*=\s*"(images\/[^"]+)"/g;

export const svgDimensions = (
  svgText: string
): { width: number; height: number } => {
  const w = /<svg\b[^>]*\bwidth="([\d.]+)"/.exec(svgText);
  const h = /<svg\b[^>]*\bheight="([\d.]+)"/.exec(svgText);
  return {
    width: w ? Math.round(parseFloat(w[1])) : 800,
    height: h ? Math.round(parseFloat(h[1])) : 600,
  };
};

export const buildImageLookup = (zip: JSZip): Map<string, string> => {
  const lookup = new Map<string, string>();
  zip.forEach((relativePath, entry) => {
    if (!entry.dir) {
      lookup.set(relativePath.replace(/\\/g, '/').toLowerCase(), relativePath);
    }
  });
  return lookup;
};

export const resolveImageKey = (
  href: string,
  lookup: Map<string, string>
): string | null => {
  const candidates = [decodeURIComponent(href).replace(/\\/g, '/')];
  if (href.includes('#')) {
    candidates.push(decodeURIComponent(href.split('#')[0]).replace(/\\/g, '/'));
  }
  for (const c of candidates) {
    const key = c.toLowerCase();
    if (lookup.has(key)) return key;
  }
  return null;
};

export interface ImportedShortcutLink extends Pick<
  NotebookObjectLink,
  'objectId' | 'sourcePage' | 'xFrac' | 'yFrac' | 'wFrac' | 'hFrac'
> {
  targetFile: string;
}

const SHORTCUT_TAG_RE =
  /<(\w+)\b([^>]*\bshortcut="page:\/\/([^"]+)"[^>]*?)(\/?)>/g;

const attrValue = (attrs: string, name: string): string | null => {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(attrs);
  return m ? m[1] : null;
};

export const extractShortcutLinks = (
  svgText: string,
  sourcePage: number,
  pageDims: { width: number; height: number }
): { svg: string; links: ImportedShortcutLink[] } => {
  const links: ImportedShortcutLink[] = [];
  if (pageDims.width <= 0 || pageDims.height <= 0) {
    return { svg: svgText, links };
  }
  let counter = 0;
  const mutated = svgText.replace(
    SHORTCUT_TAG_RE,
    (full, tag: string, attrs: string, target: string, selfClose: string) => {
      const x = parseFloat(attrValue(attrs, 'x') ?? 'NaN');
      const y = parseFloat(attrValue(attrs, 'y') ?? 'NaN');
      const w = parseFloat(attrValue(attrs, 'width') ?? 'NaN');
      const h = parseFloat(attrValue(attrs, 'height') ?? 'NaN');
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(w) ||
        !Number.isFinite(h) ||
        w <= 0 ||
        h <= 0
      ) {
        return full;
      }
      const xmlId = attrValue(attrs, 'xml:id');
      const objectId = xmlId
        ? `link-${xmlId}`
        : `link-p${sourcePage}-${counter}`;
      counter += 1;
      links.push({
        objectId,
        sourcePage,
        targetFile: target,
        xFrac: x / pageDims.width,
        yFrac: y / pageDims.height,
        wFrac: w / pageDims.width,
        hFrac: h / pageDims.height,
      });
      if (/\bdata-edit-id\s*=/.test(attrs)) return full;
      return `<${tag}${attrs} data-edit-id="${objectId}"${selfClose}>`;
    }
  );
  return { svg: mutated, links };
};

export interface ManifestPlan {
  order: string[];
  sections: NotebookSection[];
}

const orderedFileHrefs = (resource: Element): string[] =>
  Array.from(resource.getElementsByTagNameNS('*', 'file'))
    .map((f) => f.getAttribute('href')?.replace(/\\/g, '/') ?? '')
    .filter((h) => h.toLowerCase().endsWith('.svg'));

export const parseManifest = (
  manifestXml: string,
  availablePages: string[]
): ManifestPlan => {
  const plan: ManifestPlan = { order: [], sections: [] };
  const available = new Set(availablePages);

  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(manifestXml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return plan;
  } catch {
    return plan;
  }

  const resources = new Map<string, string[]>();
  for (const resource of Array.from(
    doc.getElementsByTagNameNS('*', 'resource')
  )) {
    const id = resource.getAttribute('identifier');
    if (!id) continue;
    const files = orderedFileHrefs(resource);
    if (files.length > 0) resources.set(id, files);
  }

  const seen = new Set<string>();
  const orgs = Array.from(doc.getElementsByTagNameNS('*', 'organization'));
  for (const org of orgs) {
    const items = Array.from(org.getElementsByTagNameNS('*', 'item'));
    for (const item of items) {
      const ref = item.getAttribute('identifierref') ?? '';
      const titleEl = Array.from(item.getElementsByTagNameNS('*', 'title'))[0];
      const title = (titleEl?.textContent ?? '').trim();
      const groupPages = (resources.get(ref) ?? []).filter(
        (p) => available.has(p) && !seen.has(p)
      );
      if (groupPages.length === 0) continue;
      const start = plan.order.length;
      plan.order.push(...groupPages);
      groupPages.forEach((p) => seen.add(p));
      plan.sections.push({
        title: title || `Section ${plan.sections.length + 1}`,
        startIndex: start,
        pageCount: groupPages.length,
      });
    }
    if (plan.order.length > 0) break;
  }

  if (plan.order.length === 0) {
    plan.order = (resources.get('pages') ?? []).filter((p) => available.has(p));
    plan.sections = [];
  }

  const placed = new Set(plan.order);
  const orphans = availablePages
    .filter((p) => !placed.has(p))
    .sort((a, b) => pageNumber(a) - pageNumber(b));
  plan.order.push(...orphans);

  return plan;
};

export const resolvePageOrder = async (
  zip: JSZip,
  availablePages: string[]
): Promise<ManifestPlan> => {
  const manifestEntry =
    zip.file('imsmanifest.xml') ?? zip.file(/imsmanifest\.xml$/i)[0] ?? null;
  const plan = manifestEntry
    ? parseManifest(await manifestEntry.async('string'), availablePages)
    : { order: [], sections: [] as NotebookSection[] };

  if (plan.order.length === 0) {
    plan.order = [...availablePages].sort(
      (a, b) => pageNumber(a) - pageNumber(b)
    );
  }
  return plan;
};

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export type OpenWindow = (url?: string, target?: string) => Window | null;

export const defaultOpenWindow: OpenWindow = (url, target) =>
  window.open(url, target);

export interface PrintableDocument {
  title: string;
  styles: string;
  body: string;
  awaitImages?: boolean;
  onImagesReady?: () => void;
  marginMm?: { vertical: number; horizontal: number };
  footer?: string;
  beforePrint?: (win: Window) => void | Promise<void>;
}

export const marginStyles = (m: {
  vertical: number;
  horizontal: number;
}): string => `
  @page { margin: 0; }
  table.page-margins { width: 100%; border-collapse: collapse; }
  table.page-margins > thead td, table.page-margins > tfoot td { height: ${m.vertical}mm; padding: 0; }
  table.page-margins > tfoot td { vertical-align: middle; }
  table.page-margins > tbody > tr > td { padding: 0 ${m.horizontal}mm; }
`;

export const withDrawnMargins = (body: string, footer = ''): string =>
  `<table class="page-margins"><thead><tr><td></td></tr></thead><tfoot><tr><td>${footer}</td></tr></tfoot><tbody><tr><td>${body}</td></tr></tbody></table>`;

export function printHtmlDocument(
  doc: PrintableDocument,
  openWindow: OpenWindow = defaultOpenWindow
): void {
  const printWindow = openWindow('', '_blank');
  if (!printWindow) {
    throw new Error('Printing blocked: please allow pop-ups for this site.');
  }

  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(doc.title)}</title>
    <style>${doc.styles}${doc.marginMm ? marginStyles(doc.marginMm) : ''}</style>
  </head>
  <body>${doc.marginMm ? withDrawnMargins(doc.body, doc.footer) : doc.body}</body>
</html>`);
  printWindow.document.close();

  let closed = false;
  const closeOnce = () => {
    if (closed) return;
    closed = true;
    try {
      printWindow.close();
    } catch {
      /* already closed */
    }
  };
  printWindow.onafterprint = closeOnce;
  setTimeout(closeOnce, 60_000);

  const show = () => {
    doc.onImagesReady?.();
    printWindow.focus();
    printWindow.print();
  };
  if (!doc.awaitImages && !doc.beforePrint) {
    show();
    return;
  }
  const images = Array.from(printWindow.document.images ?? []);
  const fonts = doc.beforePrint
    ? printWindow.document.fonts?.ready.catch(() => undefined)
    : undefined;
  void Promise.all([
    fonts,
    ...images.map((img) => img.decode().catch(() => undefined)),
  ])
    .then(async () => {
      try {
        await doc.beforePrint?.(printWindow);
      } catch {
        // A failed measurement prints unpadded rather than not at all.
      }
    })
    .then(show);
}

/** Marks a passage quote inside a written response; the value is the source stimulus id. */
export const QUOTE_ATTR = 'data-quote';
/** The passage words as inserted, so an edited quote can be told apart from an exact one. */
export const QUOTE_TEXT_ATTR = 'data-quote-text';

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Flattens a selection from a passage or PDF into one line of quotable text. */
export function cleanQuoteText(raw: string): string {
  return normalize(raw.replace(/-\n(?=\S)/g, ''));
}

/** True when the quoted words no longer match what was taken from the passage. */
export function isQuoteEdited(current: string, original: string): boolean {
  return normalize(current) !== normalize(original);
}

/** `“<span data-quote>words</span>” ` — marks and trailing space sit outside so typing after it stays the student's own. */
export function buildQuoteNodes(
  doc: Document,
  quote: { stimulusId: string; text: string }
): Node[] {
  const span = doc.createElement('span');
  span.setAttribute(QUOTE_ATTR, quote.stimulusId);
  span.setAttribute(QUOTE_TEXT_ATTR, quote.text);
  span.textContent = quote.text;
  return [doc.createTextNode('“'), span, doc.createTextNode('” ')];
}

/** True when a response snapshot contains a passage quote. */
export const hasPassageQuotes = (snapshot: string): boolean =>
  snapshot.includes(`${QUOTE_ATTR}=`);

/** Passage and PDF stimuli a student can quote from. */
export const QUOTABLE_SELECTOR = '[data-stimulus-quotable="true"]';

// Spacing and line-break hyphens differ between a PDF's text layer and its copied text.
const squash = (s: string) => s.replace(/[\s\u00ad-]+/g, '');

/** The stimulus id of the on-page passage or PDF that holds this text, or null. */
export function findPassageSource(
  text: string,
  root: ParentNode = document
): string | null {
  const needle = squash(cleanQuoteText(text));
  if (!needle) return null;
  for (const host of root.querySelectorAll<HTMLElement>(QUOTABLE_SELECTOR)) {
    const id = host.dataset.stimulusId;
    if (id && squash(host.textContent ?? '').includes(needle)) return id;
  }
  return null;
}

/** True when the page selection sits inside a passage or PDF. */
export function selectionInPassage(): boolean {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return false;
  const node = sel.getRangeAt(0).commonAncestorContainer;
  const el = node instanceof Element ? node : node.parentElement;
  return el?.closest(QUOTABLE_SELECTOR) != null;
}

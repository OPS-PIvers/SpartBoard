export const QUOTE_ATTR = 'data-quote';
export const QUOTE_TEXT_ATTR = 'data-quote-text';

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

export function cleanQuoteText(raw: string): string {
  return normalize(raw.replace(/-\n(?=\S)/g, ''));
}

export function isQuoteEdited(current: string, original: string): boolean {
  return normalize(current) !== normalize(original);
}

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

export const hasPassageQuotes = (snapshot: string): boolean =>
  snapshot.includes(`${QUOTE_ATTR}=`);

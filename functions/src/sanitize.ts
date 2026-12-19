const ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '{': '&#123;',
  '}': '&#125;',
  '[': '&#91;',
  ']': '&#93;',
  '`': '&#96;',
  '"': '&quot;',
  "'": '&#39;',
};

export const sanitizePrompt = (text?: string): string => {
  if (typeof text !== 'string' || text.length === 0) return '';
  return text
    .replace(/[&<>{}[\]`"']/g, (ch) => ESCAPE_MAP[ch])
    .replace(/[\r\n]+/g, ' ')
    .trim();
};

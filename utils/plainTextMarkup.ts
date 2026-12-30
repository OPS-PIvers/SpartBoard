import { escapeHtml } from '@/utils/printHtmlDocument';

const PLAIN_LINES = /^(?:<div>(?:<br>|[^<]+)<\/div>)+$/;

export const plainTextToMarkup = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => `<div>${escapeHtml(line) || '<br>'}</div>`)
    .join('');

export const markupToPlainText = (markup: string): string | null => {
  if (!PLAIN_LINES.test(markup)) return null;
  return markup
    .slice('<div>'.length, -'</div>'.length)
    .split('</div><div>')
    .map((line) =>
      line === '<br>'
        ? ''
        : line
            .replace(/&quot;/g, '"')
            .replace(/&gt;/g, '>')
            .replace(/&lt;/g, '<')
            .replace(/&amp;/g, '&')
    )
    .join('\n');
};

import DOMPurify from 'dompurify';
import { QUOTE_ATTR, QUOTE_TEXT_ATTR } from './quizQuotes';
import { MATH_ATTR } from './mathAnswer';

export const sanitizeHtml = (html: string): string => {
  if (!html) return '';

  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'b',
      'strong',
      'i',
      'em',
      'u',
      'strike',
      'ul',
      'ol',
      'li',
      'font',
      'span',
      'div',
      'p',
      'a',
      'br',
      'img',
    ],
    ALLOWED_ATTR: [
      'href',
      'style',
      'color',
      'size',
      'target',
      'src',
      'class',
      'align',
      'title',
    ],
    ADD_DATA_URI_TAGS: ['img'],
    // ALLOWED_URI_REGEXP intentionally omitted: DOMPurify's built-in default
    // already restricts dangerous protocols and is kept up to date upstream.
  });
};

export const MAX_INDENT = 5;

const indentDepth = (el: Element): number => {
  let depth = 0;
  for (let at = el.parentElement; at; at = at.parentElement)
    if (at.tagName === 'BLOCKQUOTE') depth += 1;
  return depth;
};

const capIndent = (root: DocumentFragment): void => {
  for (const quote of Array.from(root.querySelectorAll('blockquote')))
    if (indentDepth(quote) >= MAX_INDENT)
      quote.replaceWith(...Array.from(quote.childNodes));
};

const RESPONSE_BLOCK_TAGS = ['h2', 'h3', 'blockquote'];

export const sanitizeQuizResponse = (
  html: string,
  { headingsAndIndent = true }: { headingsAndIndent?: boolean } = {}
): string => {
  if (!html) return '';

  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'b',
      'strong',
      'i',
      'em',
      'u',
      'p',
      'br',
      'ul',
      'ol',
      'li',
      'span',
      ...(headingsAndIndent ? RESPONSE_BLOCK_TAGS : []),
    ],
    ALLOWED_ATTR: [QUOTE_ATTR, QUOTE_TEXT_ATTR, MATH_ATTR],
    RETURN_DOM_FRAGMENT: true,
  });
  if (!fragment) return '';
  capIndent(fragment);
  for (const el of Array.from(fragment.querySelectorAll('*'))) {
    if (el.tagName === 'SPAN' && el.hasAttribute(QUOTE_ATTR)) {
      el.removeAttribute(MATH_ATTR);
      continue;
    }
    if (el.tagName === 'SPAN' && el.hasAttribute(MATH_ATTR)) {
      el.textContent = el.textContent ?? '';
      continue;
    }
    el.removeAttribute(QUOTE_ATTR);
    el.removeAttribute(QUOTE_TEXT_ATTR);
    el.removeAttribute(MATH_ATTR);
    if (el.tagName === 'SPAN') el.replaceWith(...Array.from(el.childNodes));
  }
  const host = document.createElement('div');
  host.append(fragment);
  return host.innerHTML;
};

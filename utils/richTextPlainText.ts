// The one way to show or export a student's rich-text answer as plain text; string-only, no DOM.

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  shy: '',
  zwsp: '',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  laquo: '«',
  raquo: '»',
  times: '×',
  divide: '÷',
  deg: '°',
  plusmn: '±',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  sup2: '²',
  sup3: '³',
  cent: '¢',
  pound: '£',
  euro: '€',
  sect: '§',
  para: '¶',
  iexcl: '¡',
  iquest: '¿',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  uuml: 'ü',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  Ntilde: 'Ñ',
  Uuml: 'Ü',
  agrave: 'à',
  egrave: 'è',
  ccedil: 'ç',
  ecirc: 'ê',
  ocirc: 'ô',
};

// Characters that read as a plain space in a cell, and ones that print nothing.
const SPACE_LIKE = /[\u00a0\u2002\u2003\u2009\u202f]/g;
const INVISIBLE = /[\u200b\u00ad\ufeff]/g;

/** Decodes HTML entities in one pass, so `&amp;lt;` becomes `&lt;`, never `<`. */
export function decodeHtmlEntities(value: string): string {
  return value.replace(
    /&(?:([a-z][a-z0-9]*)|#x([0-9a-f]+)|#(\d+));/gi,
    (match, name: string | undefined, hex?: string, dec?: string) => {
      if (name) {
        if (Object.hasOwn(NAMED_ENTITIES, name)) return NAMED_ENTITIES[name];
        const lower = name.toLowerCase();
        return Object.hasOwn(NAMED_ENTITIES, lower)
          ? NAMED_ENTITIES[lower]
          : match;
      }
      const code = hex ? parseInt(hex, 16) : parseInt(dec ?? '', 10);
      const valid =
        Number.isFinite(code) &&
        code > 0 &&
        code <= 0x10ffff &&
        (code < 0xd800 || code > 0xdfff);
      return valid ? String.fromCodePoint(code) : match;
    }
  );
}

// Only real HTML element names count as tags, so a typed "x <y and z> w" stays as written.
const KNOWN_TAGS = new Set([
  'a',
  'abbr',
  'article',
  'b',
  'big',
  'blockquote',
  'body',
  'br',
  'caption',
  'center',
  'cite',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'font',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'header',
  'hr',
  'html',
  'i',
  'img',
  'ins',
  'kbd',
  'label',
  'li',
  'mark',
  'meta',
  'o:p',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'samp',
  'script',
  'section',
  'small',
  'span',
  'strike',
  'strong',
  'style',
  'sub',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'title',
  'tr',
  'tt',
  'u',
  'ul',
  'var',
  'wbr',
]);

const BLOCK_TAGS = new Set([
  'article',
  'blockquote',
  'dd',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'p',
  'pre',
  'section',
  'table',
  'tr',
]);

// Content inside these never reads as answer text.
const DROP_CONTENT_TAGS = new Set(['head', 'script', 'style', 'title']);

const TAG_RE =
  /<(\/?)([a-z][a-z0-9]*(?::[a-z]+)?)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^<>"'])*>/iy;

/** True when the text holds a tag or an entity that `richTextToPlainText` would change. */
export function looksLikeRichText(text: string): boolean {
  return /<\/?[a-z][a-z0-9]*[\s/>]|&(?:[a-z][a-z0-9]*|#x?[0-9a-f]+);/i.test(
    text
  );
}

/** Rich text as plain text: tags out, entities decoded, blocks and `<br>` as line breaks, list items as "• " or "1. ". */
export function richTextToPlainText(html: string): string {
  if (!html) return '';
  let out = '';
  const lists: { ordered: boolean; n: number }[] = [];
  let dropDepth = 0;
  let i = 0;
  const newline = () => {
    if (out !== '' && !out.endsWith('\n')) out += '\n';
  };
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      if (dropDepth === 0) out += html.slice(i);
      break;
    }
    if (dropDepth === 0) out += html.slice(i, lt);
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    TAG_RE.lastIndex = lt;
    const m = TAG_RE.exec(html);
    const name = m?.[2].toLowerCase();
    if (!m || !name || !KNOWN_TAGS.has(name)) {
      if (dropDepth === 0) out += '<';
      i = lt + 1;
      continue;
    }
    i = lt + m[0].length;
    const closing = m[1] === '/';
    if (DROP_CONTENT_TAGS.has(name)) {
      dropDepth = Math.max(0, dropDepth + (closing ? -1 : 1));
      continue;
    }
    if (dropDepth > 0) continue;
    if (name === 'br') {
      out += '\n';
    } else if (name === 'ul' || name === 'ol') {
      newline();
      if (closing) lists.pop();
      else lists.push({ ordered: name === 'ol', n: 0 });
    } else if (name === 'li') {
      newline();
      if (!closing) {
        const list = lists[lists.length - 1];
        const indent = '  '.repeat(Math.max(0, lists.length - 1));
        if (list?.ordered) {
          list.n += 1;
          out += `${indent}${list.n}. `;
        } else {
          out += `${indent}• `;
        }
      }
    } else if (name === 'td' || name === 'th') {
      if (closing) out += ' ';
    } else if (BLOCK_TAGS.has(name)) {
      newline();
    }
  }
  return decodeHtmlEntities(out)
    .replace(INVISIBLE, '')
    .replace(SPACE_LIKE, ' ')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

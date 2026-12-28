export const BLOCK_LEVEL_TAGS = new Set([
  'DIV',
  'P',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'PRE',
]);

export interface NormalizeOptions {
  wrapTag?: 'div' | 'p';
}

export const needsBlockNormalization = (
  editor: HTMLDivElement,
  options?: NormalizeOptions
): boolean => {
  const wrapTag = options?.wrapTag ?? 'div';
  let sawBlock = false;
  let sawNonBlock = false;
  let sawDivToCoerce = false;

  for (const child of editor.childNodes) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement;
      if (el.tagName === 'BR') return true;
      if (BLOCK_LEVEL_TAGS.has(el.tagName)) {
        sawBlock = true;
        if (wrapTag === 'p' && el.tagName === 'DIV') {
          sawDivToCoerce = true;
        }
      } else {
        sawNonBlock = true;
      }
    } else if (child.nodeType === Node.TEXT_NODE) {
      if ((child.nodeValue ?? '').trim().length > 0) {
        sawNonBlock = true;
      }
    }
  }
  return (sawBlock && sawNonBlock) || sawDivToCoerce;
};

export const normalizeEditorBlocks = (
  editor: HTMLDivElement,
  options?: NormalizeOptions
): void => {
  if (!needsBlockNormalization(editor, options)) return;
  wrapTopLevelContent(editor, options?.wrapTag ?? 'div');
};

export const ensureTopLevelBlocks = (
  editor: HTMLDivElement,
  options?: NormalizeOptions
): void => {
  wrapTopLevelContent(editor, options?.wrapTag ?? 'div');
};

const wrapTopLevelContent = (
  editor: HTMLDivElement,
  wrapTag: 'div' | 'p'
): void => {
  let pending: Node[] = [];
  const flushPending = (insertBefore: Node | null) => {
    if (pending.length === 0) return;
    const block = document.createElement(wrapTag);
    for (const node of pending) {
      block.appendChild(node);
    }
    editor.insertBefore(block, insertBefore);
    pending = [];
  };

  for (const child of Array.from(editor.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement;
      if (el.tagName === 'BR') {
        flushPending(child);
        if (child.parentNode === editor) editor.removeChild(child);
        continue;
      }
      if (BLOCK_LEVEL_TAGS.has(el.tagName)) {
        flushPending(child);
        if (wrapTag === 'p' && el.tagName === 'DIV') {
          const replacement = document.createElement('p');
          while (el.firstChild) replacement.appendChild(el.firstChild);
          editor.replaceChild(replacement, el);
        }
        continue;
      }
      pending.push(child);
    } else if (child.nodeType === Node.TEXT_NODE) {
      if ((child.nodeValue ?? '').trim().length === 0) {
        if (child.parentNode === editor) editor.removeChild(child);
        continue;
      }
      pending.push(child);
    }
  }
  flushPending(null);
};

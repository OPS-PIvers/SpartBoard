export const toggleList = (
  editor: HTMLElement,
  listTag: 'ul' | 'ol',
  paragraphTag: 'p' | 'div' = 'p'
): void => {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return;

  const savedOffsets = saveSelectionOffsets(editor, range);

  const blocks = collectSelectedBlocks(editor, range);
  if (blocks.length === 0) return;

  const listTagUpper = listTag.toUpperCase();
  const allInTargetList = blocks.every(
    (b) =>
      b.tagName === 'LI' &&
      b.parentElement !== null &&
      b.parentElement.tagName === listTagUpper
  );

  if (allInTargetList) {
    unwrapBlocksToParagraphs(blocks, paragraphTag);
  } else {
    wrapBlocksIntoList(editor, blocks, listTag);
  }

  restoreSelectionOffsets(editor, savedOffsets);
};

export const collectSelectedBlocks = (
  editor: HTMLElement,
  range: Range
): HTMLElement[] => {
  const result: HTMLElement[] = [];
  for (const child of Array.from(editor.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (!rangeIntersectsNode(range, child)) continue;
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      for (const li of Array.from(child.children)) {
        if (
          li instanceof HTMLElement &&
          li.tagName === 'LI' &&
          rangeIntersectsNode(range, li)
        ) {
          result.push(li);
        }
      }
    } else {
      result.push(child);
    }
  }
  return result;
};

const rangeIntersectsNode = (range: Range, node: Node): boolean => {
  const nodeRange = document.createRange();
  nodeRange.selectNode(node);
  return (
    range.compareBoundaryPoints(Range.END_TO_START, nodeRange) <= 0 &&
    range.compareBoundaryPoints(Range.START_TO_END, nodeRange) >= 0
  );
};

const wrapBlocksIntoList = (
  editor: HTMLElement,
  blocks: HTMLElement[],
  listTag: 'ul' | 'ol'
): void => {
  const firstBlock = blocks[0];
  if (!firstBlock.parentNode) return;

  let anchor: Node = firstBlock;
  if (firstBlock.tagName === 'LI') {
    const sourceList = firstBlock.parentElement;
    if (
      sourceList &&
      sourceList.parentNode === editor &&
      (sourceList.tagName === 'UL' || sourceList.tagName === 'OL')
    ) {
      const firstIdx = Array.from(sourceList.children).indexOf(firstBlock);
      if (firstIdx > 0) {
        const trailingList = document.createElement(
          sourceList.tagName.toLowerCase() as 'ul' | 'ol'
        );
        const tail = Array.from(sourceList.children).slice(firstIdx);
        for (const li of tail) trailingList.appendChild(li);
        editor.insertBefore(trailingList, sourceList.nextSibling);
        anchor = trailingList;
      } else {
        anchor = sourceList;
      }
    } else {
      while (anchor.parentNode && anchor.parentNode !== editor) {
        anchor = anchor.parentNode;
      }
      if (anchor.parentNode !== editor) return;
    }
  }

  const newList = document.createElement(listTag);
  const sourceLists = new Set<HTMLElement>();

  for (const block of blocks) {
    const li = document.createElement('li');
    while (block.firstChild) li.appendChild(block.firstChild);
    newList.appendChild(li);
    if (
      block.tagName === 'LI' &&
      block.parentElement &&
      (block.parentElement.tagName === 'UL' ||
        block.parentElement.tagName === 'OL')
    ) {
      sourceLists.add(block.parentElement);
    }
  }

  editor.insertBefore(newList, anchor);

  for (const block of blocks) {
    if (block.parentNode) block.parentNode.removeChild(block);
  }
  for (const list of sourceLists) {
    if (list.children.length === 0 && list.parentNode) {
      list.parentNode.removeChild(list);
    }
  }
};

const unwrapBlocksToParagraphs = (
  blocks: HTMLElement[],
  paragraphTag: 'p' | 'div'
): void => {
  const byList = new Map<HTMLElement, HTMLElement[]>();
  for (const li of blocks) {
    const list = li.parentElement;
    if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) continue;
    const existing = byList.get(list);
    if (existing) {
      existing.push(li);
    } else {
      byList.set(list, [li]);
    }
  }

  for (const [list, lis] of byList) {
    const listParent = list.parentNode;
    if (!listParent) continue;
    for (const li of lis) {
      const p = document.createElement(paragraphTag);
      while (li.firstChild) p.appendChild(li.firstChild);
      listParent.insertBefore(p, list);
      list.removeChild(li);
    }
    if (list.children.length === 0) {
      listParent.removeChild(list);
    }
  }
};

export interface SavedOffsets {
  start: number;
  end: number;
}

export const saveSelectionOffsets = (
  editor: HTMLElement,
  range: Range
): SavedOffsets => ({
  start: textOffsetOf(editor, range.startContainer, range.startOffset),
  end: textOffsetOf(editor, range.endContainer, range.endOffset),
});

const textOffsetOf = (
  editor: HTMLElement,
  container: Node,
  offset: number
): number => {
  if (!editor.contains(container)) return 0;
  const probe = document.createRange();
  probe.selectNodeContents(editor);
  try {
    probe.setEnd(container, offset);
  } catch {
    return 0;
  }
  return probe.toString().length;
};

export const restoreSelectionOffsets = (
  editor: HTMLElement,
  offsets: SavedOffsets
): void => {
  const sel = window.getSelection();
  if (!sel) return;
  const startPos = positionAtOffset(editor, offsets.start);
  const endPos = positionAtOffset(editor, offsets.end);
  if (!startPos || !endPos) return;
  const range = document.createRange();
  try {
    range.setStart(startPos.node, startPos.offset);
    range.setEnd(endPos.node, endPos.offset);
  } catch {
    return;
  }
  sel.removeAllRanges();
  sel.addRange(range);
};

const positionAtOffset = (
  editor: HTMLElement,
  targetOffset: number
): { node: Node; offset: number } | null => {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let count = 0;
  let lastText: Text | null = null;
  let node = walker.nextNode() as Text | null;
  while (node) {
    const len = node.nodeValue?.length ?? 0;
    if (count + len >= targetOffset) {
      return { node, offset: targetOffset - count };
    }
    count += len;
    lastText = node;
    node = walker.nextNode() as Text | null;
  }
  if (lastText) {
    return { node: lastText, offset: lastText.nodeValue?.length ?? 0 };
  }
  return null;
};

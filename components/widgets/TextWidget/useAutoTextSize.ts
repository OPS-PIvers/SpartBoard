import { useLayoutEffect, useState, type RefObject } from 'react';
import {
  DEFAULT_NOTE_FONT_SIZE,
  fitAutoTextSize,
} from '@/functions/src/shared/noteAutoText';

const fitEditor = (editor: HTMLElement, box: HTMLElement): number | null => {
  const { clientWidth, clientHeight } = box;
  if (clientWidth === 0 || clientHeight === 0) return null;
  const { overflowWrap, wordBreak } = editor.style;
  editor.style.wordBreak = 'normal';
  const size = fitAutoTextSize(clientWidth, clientHeight, (px, breakWords) => {
    editor.style.overflowWrap = breakWords ? 'break-word' : 'normal';
    editor.style.fontSize = `${px}px`;
    return {
      fitsHeight: editor.offsetHeight <= clientHeight,
      keepsWordsWhole: editor.scrollWidth <= editor.clientWidth,
    };
  });
  editor.style.fontSize = `${size}px`;
  editor.style.overflowWrap = overflowWrap;
  editor.style.wordBreak = wordBreak;
  return size;
};

export const useAutoTextSize = (
  enabled: boolean,
  editorRef: RefObject<HTMLElement | null>,
  boxRef: RefObject<HTMLElement | null>,
  fontClass = ''
): number => {
  const [size, setSize] = useState(DEFAULT_NOTE_FONT_SIZE);

  useLayoutEffect(() => {
    const editor = editorRef.current;
    const box = boxRef.current;
    if (!enabled || !editor || !box) return undefined;

    let stopped = false;
    const edits = new MutationObserver(() => refit());
    const refit = () => {
      if (stopped) return;
      const next = fitEditor(editor, box);
      edits.takeRecords();
      if (next !== null) setSize(next);
    };

    edits.observe(editor, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
    const resizes = new ResizeObserver(refit);
    resizes.observe(box);
    refit();
    void document.fonts?.ready.then(refit);
    document.fonts?.addEventListener?.('loadingdone', refit);

    return () => {
      stopped = true;
      edits.disconnect();
      resizes.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', refit);
    };
  }, [enabled, editorRef, boxRef, fontClass]);

  return size;
};

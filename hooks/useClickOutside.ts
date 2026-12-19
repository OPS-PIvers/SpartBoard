import { useEffect, useLayoutEffect, useRef, RefObject } from 'react';
import { useAllWindows } from '@/components/common/portalRoot';
import { isElementNode } from '@/utils/domHelpers';

type Handler = (event: PointerEvent) => void;

const EMPTY_REFS: ReadonlyArray<RefObject<HTMLElement | null>> = [];

export const useClickOutside = <T extends HTMLElement = HTMLElement>(
  ref: RefObject<T | null>,
  handler: Handler,
  ignoreRefs: ReadonlyArray<RefObject<HTMLElement | null>> = EMPTY_REFS
) => {
  const windows = useAllWindows();
  const ignoreRefsRef = useRef(ignoreRefs);
  const handlerRef = useRef(handler);
  useLayoutEffect(() => {
    ignoreRefsRef.current = ignoreRefs;
    handlerRef.current = handler;
  });

  useEffect(() => {
    const listener = (event: PointerEvent) => {
      const target = event.target as Node;

      if (!ref.current || ref.current.contains(target)) {
        return;
      }

      for (const ignoreRef of ignoreRefsRef.current) {
        if (ignoreRef.current && ignoreRef.current.contains(target)) {
          return;
        }
      }

      let node: Node | null = target;
      while (node && node.nodeType !== Node.DOCUMENT_NODE) {
        if (isElementNode(node) && node.dataset.clickOutsideIgnore === 'true') {
          return;
        }
        node = node.parentNode;
      }

      handlerRef.current(event);
    };

    for (const win of windows)
      win.document.addEventListener('pointerdown', listener);

    return () => {
      for (const win of windows)
        win.document.removeEventListener('pointerdown', listener);
    };
  }, [ref, windows]);
};

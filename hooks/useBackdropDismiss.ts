import { useCallback, useRef } from 'react';

type Landing = 'backdrop' | 'panel' | null;

interface BackdropDismissProps {
  onPointerDownCapture: (event: React.PointerEvent) => void;
  onPointerUpCapture: (event: React.PointerEvent) => void;
  onClickCapture: (event: React.MouseEvent) => void;
}

export const useBackdropDismiss = (
  onDismiss: (() => void) | undefined
): BackdropDismissProps => {
  const pressedOn = useRef<Landing>(null);
  const releasedOn = useRef<Landing>(null);

  const onPointerDownCapture = useCallback((event: React.PointerEvent) => {
    pressedOn.current =
      event.target === event.currentTarget ? 'backdrop' : 'panel';
    releasedOn.current = null;
  }, []);

  const onPointerUpCapture = useCallback((event: React.PointerEvent) => {
    releasedOn.current =
      event.target === event.currentTarget ? 'backdrop' : 'panel';
  }, []);

  const onClickCapture = useCallback(
    (event: React.MouseEvent) => {
      const pressed = pressedOn.current;
      const released = releasedOn.current;
      pressedOn.current = null;
      releasedOn.current = null;
      if (event.target !== event.currentTarget) return;
      if (pressed === 'panel' || released === 'panel') return;
      onDismiss?.();
    },
    [onDismiss]
  );

  return { onPointerDownCapture, onPointerUpCapture, onClickCapture };
};

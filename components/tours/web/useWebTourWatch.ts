import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { watchWebTour, type WebTourPortEvent } from './extensionClient';

const MAX_RECONNECTS = 5;
const RECONNECT_DELAY_MS = 2000;

interface WebTourWatch {
  setId: string;
  enabled: boolean;
  protocol: number;
  live: boolean;
  epoch: number;
  onEvent: (event: WebTourPortEvent) => boolean;
}

export function useWebTourWatch({
  setId,
  enabled,
  protocol,
  live,
  epoch,
  onEvent,
}: WebTourWatch): void {
  const [reconnects, setReconnects] = useState(0);
  const failures = useRef(0);
  const reconnectTimer = useRef<number | null>(null);
  const handleEvent = useEffectEvent((event: WebTourPortEvent) => {
    if (onEvent(event)) failures.current = 0;
  });
  const handleGone = useEffectEvent(() => {
    if (!live && failures.current >= MAX_RECONNECTS) return;
    failures.current++;
    reconnectTimer.current = window.setTimeout(
      () => setReconnects((n) => n + 1),
      RECONNECT_DELAY_MS
    );
  });
  useEffect(() => {
    failures.current = 0;
  }, [epoch]);
  useEffect(() => {
    if (!enabled) return;
    const stop = watchWebTour(setId, handleEvent, handleGone, protocol);
    return () => {
      if (reconnectTimer.current !== null) {
        window.clearTimeout(reconnectTimer.current);
      }
      stop();
    };
  }, [enabled, setId, reconnects, epoch, protocol]);
}

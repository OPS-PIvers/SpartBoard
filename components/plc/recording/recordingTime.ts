import {
  PLC_RECORDING_MAX_MS,
  PLC_RECORDING_WARN_MS,
} from '@/utils/plcRecording';

export function formatRecordingClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function recordingTimeLeftMs(elapsedMs: number): number | null {
  if (elapsedMs < PLC_RECORDING_WARN_MS) return null;
  return Math.max(0, PLC_RECORDING_MAX_MS - elapsedMs);
}

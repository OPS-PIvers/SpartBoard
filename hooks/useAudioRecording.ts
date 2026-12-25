import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { RecordingConfig, TakeMicState } from '@/types';
import { wrapUpThresholdSeconds } from '@/config/quizRecordingDefaults';
import type { TakeRecoveryStore } from '@/utils/takeRecoveryStore';
import { withMicPermissionPrompt } from '@/utils/permissionPrompt';

export type AudioRecordingPhase =
  | 'prep'
  | 'requesting-permission'
  | 'armed'
  | 'recording'
  | 'reviewing'
  | 'capture-unavailable';

export interface AudioTake {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  micState: 'on';
  takeId?: string;
}

export function micStateFromError(err: unknown): TakeMicState {
  const name =
    err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
  return name === 'NotAllowedError' || name === 'SecurityError'
    ? 'denied'
    : 'unavailable';
}

export interface UseAudioRecordingOptions {
  config: RecordingConfig;
  enabled: boolean;
  onPrepExpired?: (expiry: RecordingConfig['prepExpiry']) => void;
  onCaptureUnavailable?: () => void;
  onTakeReady?: (take: AudioTake) => void;
  holdTake?: boolean;
  deps?: AudioRecordingDeps;
  recovery?: { store: TakeRecoveryStore; key: string };
  audioBitsPerSecond?: number;
  constraints?: MediaTrackConstraints;
}

export const RECOVERY_CHUNK_MS = 1000;

export interface AudioRecordingDeps {
  getStream: (constraints?: MediaTrackConstraints) => Promise<MediaStream>;
  createRecorder: (
    stream: MediaStream,
    mimeType: string,
    audioBitsPerSecond?: number
  ) => MediaRecorder;
  isTypeSupported: (mimeType: string) => boolean;
  now: () => number;
}

const CANDIDATE_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

export const SPEECH_AUDIO_BITS_PER_SECOND = 32000;

function speechRecorderOptions(
  mimeType: string,
  audioBitsPerSecond = SPEECH_AUDIO_BITS_PER_SECOND
): MediaRecorderOptions {
  return mimeType ? { mimeType, audioBitsPerSecond } : { audioBitsPerSecond };
}

export const defaultAudioRecordingDeps: AudioRecordingDeps = {
  getStream: (constraints) =>
    withMicPermissionPrompt(() =>
      navigator.mediaDevices.getUserMedia({ audio: constraints ?? true })
    ),
  createRecorder: (stream, mimeType, audioBitsPerSecond) =>
    new MediaRecorder(
      stream,
      speechRecorderOptions(mimeType, audioBitsPerSecond)
    ),
  isTypeSupported: (mimeType) =>
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.isTypeSupported === 'function' &&
    MediaRecorder.isTypeSupported(mimeType),
  now: () => Date.now(),
};

function pickMimeType(deps: AudioRecordingDeps): string {
  for (const candidate of CANDIDATE_MIME_TYPES) {
    if (deps.isTypeSupported(candidate)) return candidate;
  }
  return '';
}

export interface UseAudioRecordingResult {
  phase: AudioRecordingPhase;
  prepSecondsLeft: number | null;
  recordSecondsLeft: number | null;
  wrapUpWarning: boolean;
  take: AudioTake | null;
  micState: TakeMicState | null;
  takeUrl: string | null;
  arm: () => void;
  start: () => Promise<void>;
  stop: () => void;
  discard: () => void;
  commit: (restored?: AudioTake) => AudioTake | null;
  reset: () => void;
  restore: (take: AudioTake) => boolean;
}

export function useAudioRecording(
  options: UseAudioRecordingOptions
): UseAudioRecordingResult {
  const { config, enabled, audioBitsPerSecond, constraints } = options;
  const deps = options.deps ?? defaultAudioRecordingDeps;

  const [phase, setPhase] = useState<AudioRecordingPhase>(
    config.prepSeconds > 0 ? 'prep' : 'armed'
  );
  const [prepSecondsLeft, setPrepSecondsLeft] = useState<number | null>(
    config.prepSeconds > 0 ? config.prepSeconds : null
  );
  const [recordSecondsLeft, setRecordSecondsLeft] = useState<number | null>(
    null
  );
  const [take, setTake] = useState<AudioTake | null>(null);
  const [micState, setMicState] = useState<TakeMicState | null>(null);
  const [takeUrl, setTakeUrl] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const isStartingRef = useRef(false);
  const mountedRef = useRef(true);
  const startedAtRef = useRef(0);
  const takeIdRef = useRef<string | undefined>(undefined);
  const prepTimerRef = useRef<number | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const takeUrlRef = useRef<string | null>(null);
  const recoveryRef = useRef(options.recovery);
  const { recovery } = options;
  useLayoutEffect(() => {
    recoveryRef.current = recovery;
  }, [recovery]);
  const recoveryWritesRef = useRef<Promise<void>>(Promise.resolve());

  const queueRecoveryWrite = useCallback(
    (op: (store: TakeRecoveryStore, key: string) => Promise<void>) => {
      const target = recoveryRef.current;
      if (!target) return;
      recoveryWritesRef.current = recoveryWritesRef.current
        .then(() => op(target.store, target.key))
        .catch(() => undefined);
    },
    []
  );

  const onPrepExpiredRef = useRef(options.onPrepExpired);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in timers/handlers
  onPrepExpiredRef.current = options.onPrepExpired;
  const onCaptureUnavailableRef = useRef(options.onCaptureUnavailable);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in timers/handlers
  onCaptureUnavailableRef.current = options.onCaptureUnavailable;
  const onTakeReadyRef = useRef(options.onTakeReady);
  const holdTakeRef = useRef(options.holdTake === true);
  useLayoutEffect(() => {
    onTakeReadyRef.current = options.onTakeReady;
    holdTakeRef.current = options.holdTake === true;
  });

  const clearPrepTimer = () => {
    if (prepTimerRef.current !== null) {
      clearInterval(prepTimerRef.current);
      prepTimerRef.current = null;
    }
  };
  const clearRecordTimer = () => {
    if (recordTimerRef.current !== null) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  };

  const stop = useCallback(() => {
    clearRecordTimer();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }, []);

  const start = useCallback(async () => {
    if (!enabled) return;
    if (isStartingRef.current) return;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') return;
    isStartingRef.current = true;
    clearPrepTimer();
    setPrepSecondsLeft(null);
    setPhase('requesting-permission');
    try {
      const stream = await (constraints
        ? deps.getStream(constraints)
        : deps.getStream());
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') {
        stream.getTracks().forEach((t) => t.stop());
        setMicState('unavailable');
        setPhase('capture-unavailable');
        onCaptureUnavailableRef.current?.();
        return;
      }

      chunksRef.current = [];
      streamRef.current = stream;
      const mimeType = pickMimeType(deps);
      const recorder =
        audioBitsPerSecond === undefined
          ? deps.createRecorder(stream, mimeType)
          : deps.createRecorder(stream, mimeType, audioBitsPerSecond);
      const effectiveMime = recorder.mimeType || mimeType || 'audio/webm';

      recorder.ondataavailable = (e: BlobEvent) => {
        if (!e.data || e.data.size <= 0) return;
        chunksRef.current.push(e.data);
        const chunk = e.data;
        const at = deps.now();
        queueRecoveryWrite((store, key) => store.appendChunk(key, chunk, at));
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recorderRef.current !== recorder) return;
        const durationMs = Math.max(0, deps.now() - startedAtRef.current);
        const blob = new Blob(chunksRef.current, { type: effectiveMime });
        chunksRef.current = [];
        streamRef.current = null;
        recorderRef.current = null;
        clearRecordTimer();
        setRecordSecondsLeft(null);
        const captured: AudioTake = {
          blob,
          mimeType: effectiveMime,
          durationMs,
          micState: 'on',
          ...(takeIdRef.current ? { takeId: takeIdRef.current } : {}),
        };
        const onTakeReady = onTakeReadyRef.current;
        if (onTakeReady && !holdTakeRef.current) {
          setPhase('armed');
          onTakeReady(captured);
          return;
        }
        setTake(captured);
        const url = URL.createObjectURL(blob);
        takeUrlRef.current = url;
        setTakeUrl(url);
        setPhase('reviewing');
        onTakeReady?.(captured);
      };

      recorderRef.current = recorder;
      const startedAt = deps.now();
      startedAtRef.current = startedAt;
      const takeId = recoveryRef.current ? crypto.randomUUID() : undefined;
      takeIdRef.current = takeId;
      queueRecoveryWrite((store, key) =>
        store.begin(key, effectiveMime, startedAt, { micState: 'on', takeId })
      );
      if (recoveryRef.current) recorder.start(RECOVERY_CHUNK_MS);
      else recorder.start();
      setMicState('on');
      setPhase('recording');
      setRecordSecondsLeft(config.limitSeconds);

      recordTimerRef.current = window.setInterval(() => {
        const elapsed = (deps.now() - startedAtRef.current) / 1000;
        const left = Math.max(0, Math.ceil(config.limitSeconds - elapsed));
        setRecordSecondsLeft(left);
        if (elapsed >= config.limitSeconds) stop();
      }, 250);
    } catch (err) {
      setMicState(micStateFromError(err));
      setPhase('capture-unavailable');
      onCaptureUnavailableRef.current?.();
    } finally {
      isStartingRef.current = false;
    }
  }, [
    audioBitsPerSecond,
    config.limitSeconds,
    constraints,
    deps,
    enabled,
    queueRecoveryWrite,
    stop,
  ]);

  const arm = useCallback(() => {
    clearPrepTimer();
    setPrepSecondsLeft(null);
    setPhase('armed');
  }, []);

  const startRef = useRef(start);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in effects
  startRef.current = start;

  useEffect(() => {
    if (!enabled) return;
    if (phase !== 'prep') return;
    if (config.prepSeconds <= 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- zero-length prep skips straight to armed
      setPhase('armed');
      return;
    }
    const deadline = deps.now() + config.prepSeconds * 1000;
    prepTimerRef.current = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - deps.now()) / 1000));
      setPrepSecondsLeft(left);
      if (left > 0) return;
      clearPrepTimer();
      setPrepSecondsLeft(null);
      if (config.prepExpiry === 'auto-start') {
        setPhase('armed');
        void startRef.current();
      } else if (config.prepExpiry === 'armed') {
        setPhase('armed');
      } else {
        setPhase('armed');
        onPrepExpiredRef.current?.(config.prepExpiry);
      }
    }, 250);
    return clearPrepTimer;
  }, [config.prepExpiry, config.prepSeconds, deps, enabled, phase]);

  const dropTake = useCallback(() => {
    setTake(null);
    if (takeUrlRef.current) URL.revokeObjectURL(takeUrlRef.current);
    takeUrlRef.current = null;
    setTakeUrl(null);
  }, []);

  const wipeRecovery = useCallback(
    (onlyTakeId?: string) =>
      queueRecoveryWrite((store, key) => store.remove(key, onlyTakeId)),
    [queueRecoveryWrite]
  );

  const discard = useCallback(() => {
    dropTake();
    wipeRecovery();
    setPhase('armed');
  }, [dropTake, wipeRecovery]);

  const commit = useCallback(
    (restored?: AudioTake): AudioTake | null => {
      const committed = restored ?? take;
      dropTake();
      if (committed) wipeRecovery(committed.takeId);
      setPhase('armed');
      return committed;
    },
    [dropTake, take, wipeRecovery]
  );

  const restore = useCallback((recovered: AudioTake): boolean => {
    const recorder = recorderRef.current;
    if (isStartingRef.current) return false;
    if (recorder && recorder.state !== 'inactive') return false;
    clearPrepTimer();
    setPrepSecondsLeft(null);
    setRecordSecondsLeft(null);
    if (takeUrlRef.current) URL.revokeObjectURL(takeUrlRef.current);
    const url = URL.createObjectURL(recovered.blob);
    takeUrlRef.current = url;
    setTakeUrl(url);
    setTake(recovered);
    setMicState(recovered.micState);
    setPhase('reviewing');
    return true;
  }, []);

  const reset = useCallback(() => {
    dropTake();
    setRecordSecondsLeft(null);
    setPrepSecondsLeft(config.prepSeconds > 0 ? config.prepSeconds : null);
    setPhase(config.prepSeconds > 0 ? 'prep' : 'armed');
  }, [config.prepSeconds, dropTake]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPrepTimer();
      clearRecordTimer();
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.onstop = null;
        if (recorder.state !== 'inactive') recorder.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (takeUrlRef.current) URL.revokeObjectURL(takeUrlRef.current);
    };
  }, []);

  const wrapUpWarning =
    phase === 'recording' &&
    recordSecondsLeft !== null &&
    recordSecondsLeft <= wrapUpThresholdSeconds(config.limitSeconds);

  return {
    phase,
    prepSecondsLeft,
    recordSecondsLeft,
    wrapUpWarning,
    take,
    micState,
    takeUrl,
    arm,
    start,
    stop,
    discard,
    commit,
    reset,
    restore,
  };
}

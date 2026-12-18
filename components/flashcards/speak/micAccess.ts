import type { TakeMicState } from '@/types';

export type SpeakBlockReason =
  | 'no-mic'
  | 'mic-blocked'
  | 'framed'
  | 'download-failed'
  | 'integrity'
  | 'too-slow'
  | 'no-wasm'
  | 'no-worker'
  | 'no-capture';

export type MicPermission = 'granted' | 'denied' | 'prompt';

interface PolicyLike {
  allowsFeature?: (feature: string) => boolean;
}

export function frameAllowsMic(doc: Document = document): boolean {
  const withPolicy = doc as Document & {
    permissionsPolicy?: PolicyLike;
    featurePolicy?: PolicyLike;
  };
  const policy = withPolicy.permissionsPolicy ?? withPolicy.featurePolicy;
  if (typeof policy?.allowsFeature !== 'function') return true;
  try {
    return policy.allowsFeature('microphone');
  } catch {
    return true;
  }
}

export const canCapture = (): boolean =>
  typeof navigator !== 'undefined' &&
  typeof navigator.mediaDevices?.getUserMedia === 'function' &&
  typeof MediaRecorder !== 'undefined';

export async function micPermission(): Promise<MicPermission> {
  try {
    const status = await navigator.permissions.query({
      name: 'microphone',
    });
    return status.state;
  } catch {
    return 'prompt';
  }
}

export const reasonFromMicState = (
  micState: TakeMicState | null,
  framed: boolean
): SpeakBlockReason =>
  framed ? 'framed' : micState === 'denied' ? 'mic-blocked' : 'no-mic';

export { isFramedWindow } from '@/utils/attemptHandOff';

export const isChromeOs = (): boolean =>
  typeof navigator !== 'undefined' && /\bCrOS\b/.test(navigator.userAgent);

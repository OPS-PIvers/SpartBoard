import { httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref as storageRef } from 'firebase/storage';
import { functions, storage } from '@/config/firebase';

export const GL_NARRATION_MAX_CHARS = 1500;
const SHARED_TTS_CACHE_PREFIX = 'quiz_tts_cache/';

export interface GeneratedNarration {
  source: 'generated';
  url: string;
  storagePath: string;
  voice: string;
  textHash: string;
  durationMs: number;
}

export function narrationSourceText(step: {
  label?: string;
  text?: string;
}): string {
  const label = step.label?.trim() ?? '';
  const text = step.text?.trim() ?? '';
  if (!label || !text) return label || text;
  return /[.!?:]$/.test(label) ? `${label} ${text}` : `${label}. ${text}`;
}

export async function narrationTextHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text)
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

export async function isNarrationStale(
  narration: { textHash?: string },
  step: { label?: string; text?: string }
): Promise<boolean> {
  if (!narration.textHash) return false;
  return (
    (await narrationTextHash(narrationSourceText(step))) !== narration.textHash
  );
}

export function narrationDeletionRef(
  narration:
    | { source: 'generated' | 'recorded'; storagePath?: string }
    | null
    | undefined
): { storagePath: string } | null {
  const path = narration?.storagePath;
  if (narration?.source !== 'recorded' || !path) return null;
  if (path.startsWith(SHARED_TTS_CACHE_PREFIX)) return null;
  return { storagePath: path };
}

export async function generateNarration(
  text: string,
  voice?: string
): Promise<GeneratedNarration> {
  const callable = httpsCallable<
    { text: string; voice?: string },
    Omit<GeneratedNarration, 'source' | 'url'>
  >(functions, 'synthesizeGuidedLearningNarrationV1');
  const { data } = await callable(voice ? { text, voice } : { text });
  const url = await getDownloadURL(storageRef(storage, data.storagePath));
  return { source: 'generated', url, ...data };
}

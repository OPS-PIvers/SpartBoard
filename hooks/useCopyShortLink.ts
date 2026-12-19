import { useEffect, useRef, useState } from 'react';
import { useCreateShortLink } from '@/hooks/useShortLinks';
import { resolveShortLink } from '@/utils/shortLinksApi';
import { buildShortUrl } from '@/utils/shortLinkValidation';
import { logError } from '@/utils/logError';
import { copyText } from '@/utils/copyText';

export async function copyLinkWithToast<T extends 'success' | 'error' | 'info'>(
  text: string,
  notify: (message: string, type: 'success' | T) => void,
  messages: { success: string; failure: string; failureType: T }
): Promise<boolean> {
  const ok = await copyText(text);
  if (ok) notify(messages.success, 'success');
  else notify(messages.failure, messages.failureType);
  return ok;
}

export interface ShortLinkTarget {
  destination: string;
  code: string;
  label: string;
}

export function useCopyShortLink(logContext: string): {
  state: 'idle' | 'working' | 'done';
  copy: (target: ShortLinkTarget) => Promise<void>;
} {
  const { createShortLink } = useCreateShortLink();
  const [state, setState] = useState<'idle' | 'working' | 'done'>('idle');
  const resetTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    },
    []
  );

  const getShareUrl = async ({
    destination,
    code,
    label,
  }: ShortLinkTarget): Promise<string> => {
    try {
      const existing = await resolveShortLink(code);
      if (existing?.destination === destination) return buildShortUrl(code);
      const result = await createShortLink({
        destination,
        slug: existing ? undefined : code,
        label,
      });
      if (result.ok) return buildShortUrl(result.link.code);
      const raced = await resolveShortLink(code);
      if (raced?.destination === destination) return buildShortUrl(code);
    } catch (err) {
      logError(`${logContext}.shortLink`, err, { code });
    }
    return destination;
  };

  const copy = async (target: ShortLinkTarget) => {
    if (state === 'working') return;
    setState('working');
    const ok = await copyText(await getShareUrl(target), (err) =>
      logError(`${logContext}.clipboard`, err, { code: target.code })
    );
    if (!ok) {
      setState('idle');
      return;
    }
    setState('done');
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => setState('idle'), 1500);
  };

  return { state, copy };
}

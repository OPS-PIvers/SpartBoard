import { Button } from '@/components/common/Button';
import React, { useEffect, useRef, useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { Link2, Check } from 'lucide-react';

import { useAuth } from '@/context/useAuth';
import { useCreateShortLink } from '@/hooks/useShortLinks';
import { buildShortUrl } from '@/utils/shortLinkValidation';
import { Spinner } from '@/components/common/Spinner';

interface ShortenUrlButtonProps {
  url: string;
  onShortened: (shortUrl: string) => void;
  label?: string;
  className?: string;
}

export const ShortenUrlButton: React.FC<ShortenUrlButtonProps> = ({
  url,
  onShortened,
  label,
  className,
}) => {
  const { isAdmin } = useAuth();
  const { createShortLink } = useCreateShortLink();
  const [state, setState] = useState<'idle' | 'working' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    },
    []
  );

  if (!isAdmin) return null;

  const trimmed = url.trim();
  const disabled = state === 'working' || trimmed === '';

  const handleClick = async () => {
    if (disabled) return;
    setError(null);
    setState('working');
    try {
      const result = await createShortLink({
        destination: trimmed,
        label: label?.trim() ? label.trim() : undefined,
      });
      if (!result.ok) {
        setError(result.reason);
        setState('idle');
        return;
      }
      onShortened(buildShortUrl(result.link.code));
      setState('done');
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = window.setTimeout(() => setState('idle'), 1500);
    } catch {
      setError('Failed to shorten URL.');
      setState('idle');
    }
  };

  return (
    <div className={className}>
      <Button
        {...tourAttr('admin.links.shorten-url')}
        type="button"
        onClick={() => void handleClick()}
        disabled={disabled}
        title="Create a short /r/ link for this URL"
        variant="outline"
        textCase="sentence"
        size="sm"
      >
        {state === 'working' ? (
          <Spinner size="xs" />
        ) : state === 'done' ? (
          <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
        ) : (
          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        {state === 'done' ? 'Shortened' : 'Shorten URL'}
      </Button>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
};

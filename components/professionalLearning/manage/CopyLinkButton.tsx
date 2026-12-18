import React, { useEffect, useRef, useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import { IconButton } from '@/components/common/IconButton';
import { tourFieldAttr } from '@/config/tourAnchors';
import { learningItemUrl } from '@/config/professionalLearning';
import { copyText } from '@/utils/copyText';
import { logError } from '@/utils/logError';

/** Copies a link that opens one published module or path for any staff member (after sign-in). */
export const CopyLinkButton: React.FC<{
  kind: 'module' | 'path';
  id: string;
  title: string;
  /** An error line for the page, or null to clear it. */
  onMessage: (message: string | null) => void;
}> = ({ kind, id, title, onMessage }) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );
  const copy = async () => {
    const ok = await copyText(
      learningItemUrl(window.location.origin, kind, id),
      (err) => logError('ProfessionalLearning copy link', err, { kind, id })
    );
    if (!ok) {
      onMessage("The link couldn't be copied. Try again.");
      return;
    }
    onMessage(null);
    setCopied(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <>
      <IconButton
        icon={
          copied ? (
            <Check className="h-4 w-4 text-emerald-600" />
          ) : (
            <Link2 className="h-4 w-4" />
          )
        }
        label={copied ? 'Link copied' : `Copy link to ${title}`}
        variant="ghost"
        onClick={() => void copy()}
        {...(kind === 'path'
          ? tourFieldAttr('learning.path-copy-link', 'learning', id)
          : tourFieldAttr('learning.module-copy-link', 'learning', id))}
      />
      <span role="status" className="sr-only">
        {copied ? 'Link copied' : ''}
      </span>
    </>
  );
};

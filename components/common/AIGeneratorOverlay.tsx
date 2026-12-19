import { Button } from '@/components/common/Button';
import React, { useEffect, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';

interface AIGeneratorOverlayProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  headerExtras?: React.ReactNode;
  children: React.ReactNode;
  error?: string | null;
  generating: boolean;
  canGenerate: boolean;
  onGenerate: () => void;
  generateLabel?: string;
  closeAnchor?: TourAnchorAttrs;
  generateAnchor?: TourAnchorAttrs;
}

export const AIGeneratorOverlay: React.FC<AIGeneratorOverlayProps> = ({
  open,
  onClose,
  title,
  description,
  headerExtras,
  children,
  error,
  generating,
  canGenerate,
  onGenerate,
  generateLabel = 'Generate',
  closeAnchor,
  generateAnchor,
}) => {
  const outward = useViewAsOutward();
  const onCloseRef = useRef(onClose);
  // eslint-disable-next-line react-hooks/refs -- intentional render-body ref sync to avoid stale-closure without re-subscribing the effect (CLAUDE.md pattern)
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onCloseRef.current();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [open]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-label={title}
      className="absolute inset-0 z-20 bg-white/95 backdrop-blur-xs flex items-center justify-center p-6 animate-in fade-in duration-200"
    >
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="font-black text-lg text-slate-800">{title}</h4>
            {description && (
              <p className="text-xs text-slate-500 mt-0.5">{description}</p>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {headerExtras}
            <IconButton
              icon={<X className="w-5 h-5" />}
              label="Close generator"
              size="sm"
              onClick={onClose}
              {...closeAnchor}
            />
          </div>
        </div>
        {children}
        {error && (
          <div
            role="alert"
            className="p-3 bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-xl flex items-start gap-2 text-sm text-brand-red-dark font-bold"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="whitespace-pre-wrap">{error}</span>
          </div>
        )}
        <div className="flex justify-center">
          <Button
            onClick={() => outward.run('Generate with AI', onGenerate)}
            disabled={generating || !canGenerate || outward.locked}
            title={outward.lockedTitle}
            {...generateAnchor}
            type="button"
            textCase="sentence"
            shape="xl"
          >
            {generating ? (
              <>
                <Spinner size="sm" /> Generating...
              </>
            ) : (
              generateLabel
            )}
          </Button>
        </div>
      </div>
    </div>
  );
};

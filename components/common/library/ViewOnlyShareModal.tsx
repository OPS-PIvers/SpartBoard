import { Button } from '@/components/common/Button';
import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  Link2,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  X,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { tourAttr } from '@/config/tourAnchors';
import { copyText } from '@/utils/copyText';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

export interface ViewOnlyShareModalProps {
  itemTitle: string;
  isCreating: boolean;
  createdLink: string | null;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

export const ViewOnlyShareModal: React.FC<ViewOnlyShareModalProps> = ({
  itemTitle,
  isCreating,
  createdLink,
  error,
  onConfirm,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const headerLabelId = useId();

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  const handleCopy = useCallback(async () => {
    if (!createdLink) return;
    const ok = await copyText(createdLink);
    setCopied(ok);
    setCopyFailed(!ok);
  }, [createdLink]);

  const header = (
    <div
      className={`flex items-center justify-between p-4 rounded-t-2xl text-white ${
        createdLink ? 'bg-emerald-600' : 'bg-brand-blue-primary'
      }`}
    >
      <div className="flex items-center gap-2">
        {createdLink ? (
          <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
        ) : (
          <Link2 aria-hidden="true" className="w-5 h-5" />
        )}
        <h3
          id={headerLabelId}
          className="font-black uppercase tracking-tight text-base"
        >
          {createdLink ? 'Share Link Ready' : 'Share'}
        </h3>
      </div>
      <button
        type="button"
        onClick={onClose}
        {...tourAttr('view-only-share.close')}
        className="text-white/60 hover:text-white transition-colors"
        aria-label="Close"
      >
        <X aria-hidden="true" className="w-5 h-5" />
      </button>
    </div>
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      maxWidth="max-w-sm"
      customHeader={header}
      ariaLabelledby={headerLabelId}
      contentClassName="p-5 space-y-4"
      className="overflow-hidden"
    >
      {createdLink ? (
        <>
          <div className="text-center">
            <p className="font-bold text-brand-blue-dark text-base truncate px-2">
              {itemTitle}
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 break-all text-xs text-slate-700 font-mono">
            {createdLink}
          </div>
          <div className="grid gap-2">
            <Button
              type="button"
              onClick={() => void handleCopy()}
              {...tourAttr('view-only-share.copy')}
              textCase="sentence"
              size="lg"
              shape="xl"
              fullWidth
            >
              {copied ? (
                <>
                  <Check aria-hidden="true" className="w-4 h-4" />
                  Copied!
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" className="w-4 h-4" />
                  Copy Link
                </>
              )}
            </Button>
            {copyFailed && (
              <p
                role="status"
                className="text-xs text-brand-red-primary text-center -mt-1"
              >
                Couldn&apos;t copy automatically — please select and copy the
                link above.
              </p>
            )}
            <a
              href={createdLink}
              {...tourAttr('view-only-share.open')}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors py-3 text-sm"
            >
              <ExternalLink aria-hidden="true" className="w-4 h-4" />
              Open in New Tab
            </a>
          </div>
        </>
      ) : (
        <>
          <div className="text-center">
            <p className="font-bold text-brand-blue-dark text-base truncate px-2">
              {itemTitle}
            </p>
            <SectionLabel
              as="p"
              size="xs"
              weight="black"
              tone="brandSoft"
              space="none"
              className="mt-1"
            >
              Create Share Link
            </SectionLabel>
          </div>
          <p className="text-slate-600 text-sm text-center">
            Anyone with the link can view it but can&apos;t submit anything.
          </p>
          {error && (
            <p className="text-sm text-brand-red-primary text-center font-medium">
              {error}
            </p>
          )}
          <Button
            type="button"
            onClick={onConfirm}
            disabled={isCreating}
            {...tourAttr('view-only-share.confirm')}
            textCase="sentence"
            size="lg"
            shape="xl"
            fullWidth
          >
            {isCreating ? (
              <Spinner size="sm" />
            ) : (
              <Link2 aria-hidden="true" className="w-4 h-4" />
            )}
            {isCreating ? 'Creating…' : 'Create Share Link'}
          </Button>
        </>
      )}
    </Modal>
  );
};

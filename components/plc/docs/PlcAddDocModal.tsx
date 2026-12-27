import { TextField } from '@/components/common/TextField';
import { Button } from '@/components/common/Button';
import React, { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, X } from 'lucide-react';
import type { Plc } from '@/types';
import { usePlcDocs } from '@/hooks/usePlcDocs';
import { useDashboard } from '@/context/useDashboard';
import { logError } from '@/utils/logError';
import { isGoogleFileUrl } from '@/utils/urlHelpers';
import { tourAttr } from '@/config/tourAnchors';
import { Modal } from '@/components/common/Modal';
import { IconButton } from '@/components/common/IconButton';

interface PlcAddDocModalProps {
  plc: Plc;
  onClose: () => void;
  onCreated?: (docId: string) => void;
}

export const PlcAddDocModal: React.FC<PlcAddDocModalProps> = ({
  plc,
  onClose,
  onCreated,
}) => {
  const { t } = useTranslation();
  const { addToast } = useDashboard();
  const { createDoc } = usePlcDocs(plc.id);

  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [badUrl, setBadUrl] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const fieldIdBase = useId();
  const titleId = `${fieldIdBase}-title`;
  const urlId = `${fieldIdBase}-url`;
  const modalTitle = t('plcDashboard.home.quickCreate.docModal.title', {
    defaultValue: 'Add a shared doc',
  });

  const canSubmit = title.trim().length > 0 && url.trim().length > 0;

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    const trimmedTitle = title.trim();
    const trimmedUrl = url.trim();
    if (!trimmedTitle || !trimmedUrl) return;
    if (!isGoogleFileUrl(trimmedUrl)) {
      setBadUrl(true);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const docId = await createDoc({ title: trimmedTitle, url: trimmedUrl });
      addToast(
        t('plcDashboard.home.quickCreate.docModal.groupCreated', {
          title: trimmedTitle,
          defaultValue: '"{{title}}" added to this group.',
        }),
        'success'
      );
      onCreated?.(docId);
      onClose();
    } catch (err) {
      logError('PlcAddDocModal.createDoc', err, { plcId: plc.id });
      addToast(
        err instanceof Error
          ? err.message
          : t('plcDashboard.home.quickCreate.docModal.failed', {
              defaultValue: "Couldn't add that doc. Please try again.",
            }),
        'error'
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={submitting ? () => undefined : onClose}
      closeOnBackdrop={false}
      variant="bare"
      zIndex="z-modal-nested"
      ariaLabel={modalTitle}
      className="overflow-hidden rounded-2xl bg-white shadow-2xl"
    >
      <div>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-blue-primary/10">
              <FileText
                className="w-4 h-4 text-brand-blue-primary"
                aria-hidden="true"
              />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {modalTitle}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {t('plcDashboard.home.quickCreate.docModal.subtitle', {
                  name: plc.name,
                  defaultValue: 'Shared with {{name}}',
                })}
              </p>
            </div>
          </div>
          <IconButton
            icon={<X className="w-5 h-5" />}
            label={t('common.close', { defaultValue: 'Close' })}
            size="sm"
            shape="square"
            {...tourAttr('plc-docs.add-close')}
            onClick={onClose}
          />
        </div>

        {/* Body */}
        <div className="space-y-4 px-6 py-5">
          <div>
            <label
              htmlFor={titleId}
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              {t('plcDashboard.home.quickCreate.docModal.titleLabel', {
                defaultValue: 'Title',
              })}
            </label>
            <TextField
              anchor={tourAttr('plc-docs.add-title')}
              id={titleId}
              autoFocus
              value={title}
              onChange={setTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSubmit();
              }}
              disabled={submitting}
              placeholder={t('plcDashboard.docs.titlePlaceholder', {
                defaultValue: 'Doc title',
              })}
              className="placeholder-slate-400"
            />
          </div>
          <div>
            <label
              htmlFor={urlId}
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              {t('plcDashboard.home.quickCreate.docModal.groupUrlLabel', {
                defaultValue: 'Link',
              })}
            </label>
            <TextField
              anchor={tourAttr('plc-docs.add-url')}
              id={urlId}
              type="url"
              value={url}
              onChange={(next) => {
                setUrl(next);
                setBadUrl(false);
              }}
              error={
                badUrl
                  ? t('plcDashboard.home.quickCreate.docModal.groupBadUrl', {
                      defaultValue:
                        'Paste a Google Docs, Sheets, Slides or Drive link.',
                    })
                  : undefined
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSubmit();
              }}
              disabled={submitting}
              placeholder={t('plcDashboard.docs.groupUrlPlaceholder', {
                defaultValue: 'Paste a link',
              })}
              className="placeholder-slate-400"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-6 py-4">
          <Button
            {...tourAttr('plc-docs.add-cancel')}
            type="button"
            onClick={onClose}
            variant="quiet"
            textCase="sentence"
          >
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button
            {...tourAttr('plc-docs.add-submit')}
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting || !canSubmit}
            textCase="sentence"
          >
            {submitting
              ? t('plcDashboard.home.quickCreate.docModal.adding', {
                  defaultValue: 'Adding…',
                })
              : t('plcDashboard.home.quickCreate.docModal.add', {
                  defaultValue: 'Add doc',
                })}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

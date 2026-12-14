import { Button } from '@/components/common/Button';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { LazyChunkErrorBoundary } from '@/components/common/LazyChunkErrorBoundary';
import { Modal } from '@/components/common/Modal';
import { loadAdminSettings } from './adminSettingsLoader';
import type { AdminSettingsTabRequest } from '@/components/admin/AdminSettings';
import { Spinner } from '@/components/common/Spinner';

// Lazy: AdminSettings pulls in recharts + the admin surface (~1.2MB) but only admins open it.
const AdminSettings = React.lazy(() =>
  loadAdminSettings().then((m) => ({ default: m.AdminSettings }))
);

const LoadingOverlay: React.FC<{ label: string }> = ({ label }) => (
  <div
    role="status"
    aria-label={label}
    className="fixed inset-0 z-modal flex items-center justify-center bg-slate-900/40"
  >
    <Spinner size="lg" className="text-white" />
  </div>
);

export const AdminSettingsSlot: React.FC<{
  onClose: () => void;
  tabRequest?: AdminSettingsTabRequest;
}> = ({ onClose, tabRequest }) => {
  const { t } = useTranslation();
  const loadingLabel = t('sidebar.header.adminSettingsLoading');
  return (
    <LazyChunkErrorBoundary
      fallback={({ onRetry, updating }) =>
        updating ? (
          <LoadingOverlay label={loadingLabel} />
        ) : (
          <Modal
            isOpen
            onClose={onClose}
            variant="bare"
            ariaLabel={t('sidebar.header.adminSettingsLoadFailed')}
          >
            <div className="mx-auto flex w-fit flex-col items-center gap-4 rounded-xl bg-white px-6 py-5 text-slate-700 shadow-xl">
              <p className="text-sm font-medium">
                {t('sidebar.header.adminSettingsLoadFailed')}
              </p>
              <div className="flex justify-center gap-2">
                <Button // no-tour-anchor: error fallback shown only when Admin Settings fails to load
                  type="button"
                  onClick={onClose}
                  variant="quiet"
                  textCase="sentence"
                >
                  {t('common.close')}
                </Button>
                <Button // no-tour-anchor: error fallback shown only when Admin Settings fails to load
                  type="button"
                  onClick={onRetry}
                  textCase="sentence"
                >
                  {t('sidebar.header.adminSettingsReload')}
                </Button>
              </div>
            </div>
          </Modal>
        )
      }
    >
      <React.Suspense fallback={<LoadingOverlay label={loadingLabel} />}>
        <AdminSettings onClose={onClose} tabRequest={tabRequest} />
      </React.Suspense>
    </LazyChunkErrorBoundary>
  );
};

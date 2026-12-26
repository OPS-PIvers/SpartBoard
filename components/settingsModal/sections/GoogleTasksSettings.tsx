import React from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { useTranslation } from 'react-i18next';
import { httpsCallable } from 'firebase/functions';

import { functions, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { Toggle } from '@/components/common/Toggle';
import { requestAndExchangeAuthCode } from '@/utils/googleOAuthRefresh';
import { logError } from '@/utils/logError';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

export const GOOGLE_TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';

interface SyncStatus {
  enabled: boolean;
  disconnectReason: string | null;
  syncedCount: number;
}

export const GoogleTasksSettings: React.FC = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const uid = user?.uid;
  const [status, setStatus] = React.useState<SyncStatus | null>(null);
  const [statusFailed, setStatusFailed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!uid || isAuthBypass) return undefined;
    let cancelled = false;
    httpsCallable<void, SyncStatus>(functions, 'getGoogleTasksSyncStatusV1')()
      .then((res) => {
        if (cancelled) return;
        setStatusFailed(false);
        setStatus(res.data);
      })
      .catch((err: unknown) => {
        logError('GoogleTasksSettings.status', err, { uid });
        if (!cancelled) setStatusFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const failed = t('settings.connectedApps.googleTasks.failed', {
    defaultValue: "Couldn't connect to Google Tasks. Try again.",
  });

  const setEnabled = async (enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (enabled) {
        const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
          string | undefined;
        if (!clientId) throw new Error('VITE_GOOGLE_CLIENT_ID is not set');
        const outcome = await requestAndExchangeAuthCode(
          clientId,
          user?.email ?? undefined,
          [GOOGLE_TASKS_SCOPE]
        );
        if (outcome.kind === 'cancelled') return;
        if (outcome.kind !== 'success') {
          throw new Error(
            outcome.kind === 'error' ? outcome.reason : outcome.cause
          );
        }
      }
      const res = await httpsCallable<
        { enabled: boolean },
        { enabled: boolean; syncedCount: number }
      >(
        functions,
        'setGoogleTasksSyncV1'
      )({ enabled });
      setStatus({
        enabled: res.data.enabled,
        disconnectReason: null,
        syncedCount: res.data.syncedCount,
      });
    } catch (err) {
      logError('GoogleTasksSettings.setEnabled', err, { enabled });
      setError(failed);
    } finally {
      setBusy(false);
    }
  };

  const needsReconnect =
    !!status && !status.enabled && !!status.disconnectReason;

  return (
    <div className="mt-6">
      <SectionLabel as="h3" size="xs" tracking="wider" tone="faint" space="md">
        {t('settings.connectedApps.googleTasks.heading', {
          defaultValue: 'Google Tasks',
        })}
      </SectionLabel>
      <div className="border-t border-slate-200 pt-3">
        <div className="flex items-center gap-3 text-sm">
          <span className="flex-1 font-medium text-slate-800">
            {t('settings.connectedApps.googleTasks.toggle', {
              defaultValue: 'Send my team action items to Google Tasks',
            })}
          </span>
          {statusFailed ? null : busy || status === null ? (
            <Spinner size="sm" tone="muted" />
          ) : (
            <Toggle
              checked={status.enabled}
              onChange={(next) => {
                void setEnabled(next);
              }}
              size="sm"
              showLabels={false}
              anchor={tourAttr('connected-apps.google-tasks-sync')}
              label={t('settings.connectedApps.googleTasks.toggle', {
                defaultValue: 'Send my team action items to Google Tasks',
              })}
            />
          )}
        </div>
        {statusFailed && (
          <p className="mt-1.5 text-xs text-brand-red-primary" role="alert">
            {t('settings.connectedApps.googleTasks.statusFailed', {
              defaultValue:
                "Couldn't check Google Tasks sync. Refresh to try again.",
            })}
          </p>
        )}
        {status?.enabled && (
          <p className="mt-1.5 text-xs text-slate-500">
            {t('settings.connectedApps.googleTasks.connected', {
              defaultValue: 'Connected · {{count}} items synced',
              count: status.syncedCount,
            })}
          </p>
        )}
        {needsReconnect && !busy && (
          <div className="mt-1.5 flex items-center gap-2 text-xs">
            <span className="text-brand-red-primary">
              {t('settings.connectedApps.googleTasks.stopped', {
                defaultValue: 'Google Tasks stopped syncing.',
              })}
            </span>
            <button // no-tour-anchor: shows only after Google Tasks sync fails
              type="button"
              onClick={() => {
                void setEnabled(true);
              }}
              className="font-semibold text-brand-blue-primary underline"
            >
              {t('settings.connectedApps.googleTasks.reconnect', {
                defaultValue: 'Reconnect',
              })}
            </button>
          </div>
        )}
        {error && (
          <p className="mt-1.5 text-xs text-brand-red-primary" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
};

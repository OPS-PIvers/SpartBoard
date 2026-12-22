import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Users2, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { Plc } from '@/types';
import { getPlcMembers } from '@/utils/plc';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { usePlcs } from '@/hooks/usePlcs';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import type { FolderShareMode } from '@/components/common/library/folderShare';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';

export interface PlcShareFolderOptions {
  mode: FolderShareMode;
  onModeChange: (mode: FolderShareMode) => void;
  itemCount: number;
  syncedPlcIds: readonly string[];
  onStopSync: (plcId: string) => Promise<void>;
}

interface PlcShareTargetModalProps {
  plcs: Plc[];
  quizTitle: string;
  onConfirm: (plcId: string) => void | Promise<void>;
  onClose: () => void;
  folder?: PlcShareFolderOptions;
}

const LeftPlcRows: React.FC<{
  ids: readonly string[];
  stopSyncButton: (plcId: string) => React.ReactNode;
}> = ({ ids, stopSyncButton }) => {
  const { t } = useTranslation();
  const { plcs, loading, error } = usePlcs();
  if (loading || error) return null;
  return ids
    .filter((id) => !plcs.some((plc) => plc.id === id))
    .map((id) => (
      <div key={id} className="flex items-center gap-2">
        <div className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3 py-2.5">
          <div className="text-sm font-bold text-slate-800 truncate">
            {t('plcDashboard.shareTargetModal.leftPlc', {
              defaultValue: 'A PLC you left',
            })}
          </div>
          <div className="text-xxs text-slate-500">
            {t('plcDashboard.shareTargetModal.syncing', {
              defaultValue: 'Syncing',
            })}
          </div>
        </div>
        {stopSyncButton(id)}
      </div>
    ));
};

export const PlcShareTargetModal: React.FC<PlcShareTargetModalProps> = ({
  plcs,
  quizTitle,
  onConfirm,
  onClose,
  folder,
}) => {
  const { t } = useTranslation();
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  const stopSync = async (plcId: string) => {
    if (!folder || stoppingId) return;
    setStoppingId(plcId);
    setError(null);
    try {
      await folder.onStopSync(plcId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not stop syncing.');
    } finally {
      setStoppingId(null);
    }
  };
  const synced = folder?.syncedPlcIds ?? [];
  const unlisted = synced.filter((id) => !plcs.some((plc) => plc.id === id));
  const listed = synced.filter((id) => !unlisted.includes(id));
  const canShare = !folder || plcs.length > 0;
  const onlySynced = listed.length === 1 ? listed[0] : '';
  const initialSelected = plcs.length === 1 ? plcs[0].id : onlySynced;
  const [selectedId, setSelectedId] = useState<string>(initialSelected);
  const [submitting, setSubmitting] = useState(false);
  const stopSyncButton = (plcId: string) => (
    <Button
      {...tourAttr('plc-share.stop-sync')}
      type="button"
      variant="quiet"
      textCase="sentence"
      size="sm"
      disabled={submitting || stoppingId != null}
      onClick={() => void stopSync(plcId)}
    >
      {stoppingId === plcId && <Spinner size="xs" />}
      {t('plcDashboard.shareTargetModal.stopSync', {
        defaultValue: 'Stop syncing',
      })}
    </Button>
  );
  const [error, setError] = useState<string | null>(null);

  const outward = useViewAsOutward();
  const emptyCopy = folder?.itemCount === 0 && folder.mode === 'copy';
  const canSubmit =
    !!selectedId && !submitting && !outward.locked && !emptyCopy;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    if (
      outward.active &&
      !(await outward.confirm('Share to PLC', VIEW_AS_WRITES.sharePlc))
    )
      return;
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(selectedId);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('plcDashboard.shareTargetModal.shareFailed', {
              defaultValue: 'Share failed.',
            })
      );
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={submitting ? () => undefined : onClose}
      ariaLabel={t('plcDashboard.shareTargetModal.groupAriaLabel', {
        defaultValue: 'Pick a team to share with',
      })}
      maxWidth="max-w-md"
      contentClassName=""
      customHeader={
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl">
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
              <Users2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {t('plcDashboard.shareTargetModal.groupTitle', {
                  defaultValue: 'Share with team',
                })}
              </h2>
              <p className="text-xs text-white/80 mt-0.5 truncate max-w-[20rem]">
                {quizTitle}
              </p>
            </div>
          </div>
          <IconButton
            icon={<X className="w-5 h-5" />}
            label={t('plcDashboard.shareTargetModal.close', {
              defaultValue: 'Close',
            })}
            variant="on-dark"
            size="xs"
            shape="square"
            className="shrink-0"
            {...tourAttr('plc-share.close')}
            onClick={onClose}
            disabled={submitting}
          />
        </div>
      }
    >
      <div className="px-5 pb-5 pt-4 space-y-4">
        {plcs.length === 0 && (
          <p className="text-sm text-slate-600">
            {t('plcDashboard.shareTargetModal.noTeams', {
              defaultValue: 'Join a PLC to share with teammates.',
            })}
          </p>
        )}
        <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar -mx-1 px-1 pb-1">
          {plcs.map((plc) => (
            <div key={plc.id} className="flex items-center gap-2">
              <label
                className={`flex flex-1 min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 cursor-pointer transition-colors ${
                  selectedId === plc.id
                    ? 'border-brand-blue-primary bg-brand-blue-lighter/30'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <input
                  {...tourFieldAttr('plc-share.target', 'plc', plc.id)}
                  type="radio"
                  name="plc-share-target"
                  value={plc.id}
                  checked={selectedId === plc.id}
                  onChange={() => setSelectedId(plc.id)}
                  className="h-4 w-4 accent-brand-blue-primary"
                  disabled={submitting}
                  aria-label={plc.name}
                />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-slate-800 truncate">
                    {plc.name}
                  </div>
                  <div className="text-xxs text-slate-500">
                    {t('plcDashboard.shareTargetModal.memberCount', {
                      count: getPlcMembers(plc).length,
                      defaultValue: '{{count}} member',
                      defaultValue_other: '{{count}} members',
                    })}
                    {folder?.syncedPlcIds.includes(plc.id) &&
                      ` · ${t('plcDashboard.shareTargetModal.syncing', {
                        defaultValue: 'Syncing',
                      })}`}
                  </div>
                </div>
              </label>
              {folder?.syncedPlcIds.includes(plc.id) && stopSyncButton(plc.id)}
            </div>
          ))}
          {unlisted.length > 0 && (
            <LeftPlcRows ids={unlisted} stopSyncButton={stopSyncButton} />
          )}
        </div>

        {folder && canShare && (
          <div className="space-y-2">
            <SegmentedControl<FolderShareMode>
              role="radiogroup"
              fullWidth
              ariaLabel={t('plcDashboard.shareTargetModal.folderMode', {
                defaultValue: 'How to share',
              })}
              value={folder.mode}
              onChange={folder.onModeChange}
              options={[
                {
                  value: 'copy',
                  label: t('plcDashboard.shareTargetModal.copy', {
                    defaultValue: 'Copy',
                  }),
                  anchor: tourAttr('plc-share.folder-copy'),
                },
                {
                  value: 'sync',
                  label: t('plcDashboard.shareTargetModal.sync', {
                    defaultValue: 'Sync',
                  }),
                  anchor: tourAttr('plc-share.folder-sync'),
                },
              ]}
            />
            <p className="text-xs text-slate-600">
              {emptyCopy
                ? t('plcDashboard.shareTargetModal.emptyFolder', {
                    defaultValue: 'This folder is empty.',
                  })
                : folder.mode === 'copy'
                  ? t('plcDashboard.shareTargetModal.copyHint', {
                      count: folder.itemCount,
                      defaultValue:
                        'Shares the {{count}} item in this folder now.',
                      defaultValue_other:
                        'Shares the {{count}} items in this folder now.',
                    })
                  : t('plcDashboard.shareTargetModal.syncHint', {
                      defaultValue:
                        'Shares this folder now. Items you add or edit later are shared too.',
                    })}
            </p>
          </div>
        )}

        {error && (
          <div className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            {...tourAttr('plc-share.cancel')}
            type="button"
            onClick={onClose}
            disabled={submitting}
            variant="quiet"
            textCase="sentence"
            size="sm"
          >
            {t('plcDashboard.shareTargetModal.cancel', {
              defaultValue: 'Cancel',
            })}
          </Button>
          {canShare && (
            <Button
              {...tourAttr('plc-share.submit')}
              type="button"
              onClick={() => void handleSubmit()}
              disabled={!canSubmit}
              title={outward.lockedTitle}
              textCase="sentence"
              size="sm"
            >
              {submitting && <Spinner size="xs" />}
              {t('plcDashboard.shareTargetModal.submit', {
                defaultValue: 'Share',
              })}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};

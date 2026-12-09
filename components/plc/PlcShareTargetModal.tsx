/**
 * PlcShareTargetModal — picker shown to a teacher who clicks "Share with
 * PLC" on a quiz from their library. Lets them choose which of their PLCs
 * to share with. If they only belong to one PLC, the form preselects it
 * and the user just confirms.
 *
 * The actual share write (creating the synced group + the PLC subcoll
 * doc) is done by the caller via the `onConfirm(plcId)` callback — this
 * component is a pure picker.
 */

import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Users2, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { Plc } from '@/types';
import { getPlcMembers } from '@/utils/plc';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import type { FolderShareMode } from '@/components/common/library/folderShare';

/** Folder sharing extras: Copy or Sync, and the PLCs the folder already syncs with. */
export interface PlcShareFolderOptions {
  mode: FolderShareMode;
  onModeChange: (mode: FolderShareMode) => void;
  /** Items in the folder and its subfolders. */
  itemCount: number;
  syncedPlcIds: readonly string[];
  onStopSync: (plcId: string) => Promise<void>;
}

interface PlcShareTargetModalProps {
  /** PLCs the user is a current member of. Caller filters; modal renders as-is. */
  plcs: Plc[];
  /** Title of the quiz being shared, displayed under the modal header. */
  quizTitle: string;
  onConfirm: (plcId: string) => void | Promise<void>;
  onClose: () => void;
  /** Shown when sharing a whole folder. */
  folder?: PlcShareFolderOptions;
}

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
  const onlySynced =
    folder?.syncedPlcIds.length === 1 ? folder.syncedPlcIds[0] : '';
  const initialSelected = plcs.length === 1 ? plcs[0].id : onlySynced;
  const [selectedId, setSelectedId] = useState<string>(initialSelected);
  const [submitting, setSubmitting] = useState(false);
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
          <button
            {...tourAttr('plc-share.close')}
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label={t('plcDashboard.shareTargetModal.close', {
              defaultValue: 'Close',
            })}
            className="shrink-0 rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white transition-colors disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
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
              {folder?.syncedPlcIds.includes(plc.id) && (
                <Button
                  {...tourAttr('plc-share.stop-sync')}
                  type="button"
                  variant="quiet"
                  textCase="sentence"
                  size="sm"
                  disabled={submitting || stoppingId != null}
                  onClick={() => void stopSync(plc.id)}
                >
                  {stoppingId === plc.id && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  {t('plcDashboard.shareTargetModal.stopSync', {
                    defaultValue: 'Stop syncing',
                  })}
                </Button>
              )}
            </div>
          ))}
        </div>

        {folder && (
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
          <Button
            {...tourAttr('plc-share.submit')}
            type="button"
            onClick={() => void handleSubmit()}
            disabled={!canSubmit}
            title={outward.lockedTitle}
            textCase="sentence"
            size="sm"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {t('plcDashboard.shareTargetModal.submit', {
              defaultValue: 'Share',
            })}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

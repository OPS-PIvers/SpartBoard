import { Button } from '@/components/common/Button';
import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Share2, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SearchField } from '@/components/common/SearchField';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import type { WidgetType } from '@/types';
import { StatusBadge } from '@/components/common/StatusBadge';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';

export interface PlcSharePickerItem {
  id: string;
  title: string;
  metaLine?: string;
  alreadyShared?: boolean;
  updatable?: boolean;
}

interface PlcSharePickerModalProps {
  title: string;
  subtitle: string;
  prompt?: string;
  emptyMessage: string;
  items: PlcSharePickerItem[];
  onPick: (itemId: string) => Promise<void>;
  onClose: () => void;
  widgetType?: WidgetType;
}

export const PlcSharePickerModal: React.FC<PlcSharePickerModalProps> = ({
  title,
  subtitle,
  prompt,
  emptyMessage,
  items,
  onPick,
  onClose,
  widgetType,
}) => {
  const accent = widgetType ? LIBRARY_HEADER_ACCENTS[widgetType] : undefined;
  const outward = useViewAsOutward();
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.title.toLowerCase().includes(q));
  }, [items, query]);

  const handlePick = async (itemId: string) => {
    if (busyRef.current || outward.locked) return;
    if (
      outward.active &&
      !(await outward.confirm('Share to PLC', VIEW_AS_WRITES.sharePlc))
    )
      return;
    busyRef.current = true;
    setBusyId(itemId);
    try {
      await onPick(itemId);
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  return (
    <Modal
      isOpen
      onClose={busyId ? () => undefined : onClose}
      ariaLabel={title}
      maxWidth="max-w-md"
      contentClassName=""
      customHeader={
        <div
          className="flex items-start justify-between gap-3 px-5 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl"
          style={accent ? { backgroundColor: accent } : undefined}
        >
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">{title}</h2>
              <p className="text-xs text-white/80 mt-0.5 truncate max-w-[20rem]">
                {subtitle}
              </p>
            </div>
          </div>
          <IconButton
            icon={<X className="w-5 h-5" />}
            label={t('plcDashboard.sharePicker.close', {
              defaultValue: 'Close',
            })}
            variant="on-dark"
            size="xs"
            shape="square"
            className="shrink-0"
            {...tourAttr('plc-share.close')}
            onClick={onClose}
            disabled={!!busyId}
          />
        </div>
      }
    >
      <div className="px-5 pb-5 pt-4 space-y-3">
        {prompt && <p className="text-xs text-slate-600">{prompt}</p>}

        {items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center">
            <p className="text-sm text-slate-600">{emptyMessage}</p>
          </div>
        ) : (
          <>
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder={t('plcDashboard.sharePicker.searchPlaceholder', {
                defaultValue: 'Search…',
              })}
              anchor={tourAttr('plc-share.search')}
            />

            <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar -mx-1 px-1 pb-1">
              {filtered.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-3">
                  {t('plcDashboard.sharePicker.noMatches', {
                    defaultValue: 'No matches.',
                  })}
                </p>
              ) : (
                filtered.map((item) => {
                  const rowBusy = busyId === item.id;
                  const updates = !!item.alreadyShared && !!item.updatable;
                  const disabled =
                    (!!item.alreadyShared && !updates) ||
                    !!busyId ||
                    outward.locked;
                  const RowIcon = updates ? RefreshCw : Share2;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-slate-800 truncate">
                            {item.title}
                          </span>
                          {item.alreadyShared && (
                            <StatusBadge tone="success">
                              {t('plcDashboard.sharePicker.alreadyShared', {
                                defaultValue: 'Already shared',
                              })}
                            </StatusBadge>
                          )}
                        </div>
                        {item.metaLine && (
                          <p className="text-xxs text-slate-500 mt-0.5 truncate">
                            {item.metaLine}
                          </p>
                        )}
                      </div>
                      <Button
                        {...tourFieldAttr(
                          'plc-share.pick-item',
                          'plc',
                          item.id
                        )}
                        type="button"
                        onClick={() => void handlePick(item.id)}
                        disabled={disabled}
                        title={outward.lockedTitle}
                        style={accent ? { backgroundColor: accent } : undefined}
                        textCase="sentence"
                        size="sm"
                        className="shrink-0"
                      >
                        {rowBusy ? (
                          <Spinner size="xs" />
                        ) : (
                          <RowIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {updates
                          ? t('plcDashboard.sharePicker.updateAction', {
                              defaultValue: 'Update',
                            })
                          : t('plcDashboard.sharePicker.shareAction', {
                              defaultValue: 'Share',
                            })}
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

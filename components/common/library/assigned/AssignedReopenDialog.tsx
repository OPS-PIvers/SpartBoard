import { Button } from '@/components/common/Button';
import React, { useId, useState } from 'react';
import { Select } from '@/components/common/Select';
import { Modal } from '@/components/common/Modal';
import { tourAttr } from '@/config/tourAnchors';
import type { AssignedStatus } from '@/utils/assignedStatus';
import { Spinner } from '@/components/common/Spinner';

type Who = 'everyone' | 'students';

const ALL_CLASSES = '';

export interface AssignedReopenDialogProps {
  title: string;
  status: AssignedStatus;
  onPickStudents?: (classKey: string | null) => void;
  onReopen: (classKey: string | null) => Promise<unknown> | void;
  onClose: () => void;
}

export const AssignedReopenDialog: React.FC<AssignedReopenDialogProps> = ({
  title,
  status,
  onPickStudents,
  onReopen,
  onClose,
}) => {
  const closed = status.classes.filter((c) => c.status === 'closed');
  const [classKey, setClassKey] = useState(closed[0]?.key ?? '');
  const [who, setWho] = useState<Who>('everyone');
  const [busy, setBusy] = useState(false);
  const selectId = useId();
  const options: { id: Who; label: string }[] = [
    { id: 'everyone', label: 'Everyone in the class' },
    ...(onPickStudents
      ? [{ id: 'students' as const, label: 'Selected students only' }]
      : []),
  ];
  const pickClass = !status.singleLine;
  const classOptions = [
    ...(who === 'students' && closed.length > 1
      ? [{ value: ALL_CLASSES, label: 'All classes' }]
      : []),
    ...closed.map((c) => ({
      value: c.key,
      label: c.label || 'All students',
    })),
  ];

  const confirm = async () => {
    if (who === 'students' && onPickStudents) {
      onClose();
      onPickStudents(
        status.singleLine || classKey === ALL_CLASSES ? null : classKey
      );
      return;
    }
    setBusy(true);
    try {
      await onReopen(status.singleLine ? null : classKey);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={busy ? () => undefined : onClose}
      title="Reopen"
      ariaLabel={`Reopen ${title}`}
      maxWidth="max-w-sm"
      contentClassName="px-5 pt-3 pb-1"
      footerClassName="px-5 pb-5 pt-3"
      captureEscape
      footer={
        <div className="flex justify-center gap-2">
          <Button
            type="button"
            onClick={onClose}
            disabled={busy}
            {...tourAttr('assigned-reopen.cancel')}
            variant="outline"
            textCase="sentence"
            shape="xl"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void confirm()}
            disabled={busy || (who === 'everyone' && pickClass && !classKey)}
            {...tourAttr('assigned-reopen.confirm')}
            textCase="sentence"
            shape="xl"
          >
            {busy && <Spinner size="sm" />}
            Reopen
          </Button>
        </div>
      }
    >
      <p className="text-sm font-semibold text-slate-800 [overflow-wrap:anywhere]">
        {title}
      </p>
      {pickClass && (
        <div className="mt-3 flex items-center gap-2">
          <label
            htmlFor={selectId}
            className="w-14 shrink-0 text-sm font-semibold text-slate-700"
          >
            Class
          </label>
          <Select
            id={selectId}
            value={classKey}
            onChange={setClassKey}
            disabled={busy}
            anchor={tourAttr('assigned-reopen.class')}
            className="min-w-0 flex-1"
            options={classOptions}
          />
        </div>
      )}
      <div
        role="radiogroup"
        aria-label="Who can reopen it"
        className="mt-3 space-y-2"
      >
        {options.map((opt) => {
          const on = who === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                setWho(opt.id);
                if (opt.id === 'everyone' && classKey === ALL_CLASSES)
                  setClassKey(closed[0]?.key ?? '');
              }}
              disabled={busy}
              {...tourAttr('assigned-reopen.who')}
              className={`w-full rounded-xl border px-4 py-2.5 text-left text-sm font-semibold transition-colors focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 ${
                on
                  ? 'border-brand-blue-primary bg-brand-blue-lighter/30 text-slate-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </Modal>
  );
};

// Before the Assign dialog: the item is already live for some classes, so edit that assignment or assign a new copy.
import React from 'react';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/common/Modal';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { AssignLiveAlertValue } from './assignOpenCheck';

export const AssignLiveAlert: React.FC<{
  alert: AssignLiveAlertValue;
  /** The item's title. */
  title: string;
  onCancel: () => void;
  zIndex?: string;
}> = ({ alert, title, onCancel, zIndex }) => {
  const editLabel = alert.editLabel ?? 'Edit';
  const verb = editLabel.split(' ')[0];
  const one = alert.classes.length === 1;
  return (
    <Modal
      isOpen
      onClose={onCancel}
      title="Already live"
      ariaLabel={`${title} is already live`}
      maxWidth="max-w-md"
      contentClassName="px-5 pt-3 pb-4"
      footerClassName="px-5 pb-5 pt-3"
      captureEscape
      {...(zIndex ? { zIndex } : {})}
      footer={
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            variant="outline"
            textCase="sentence"
            shape="xl"
            onClick={onCancel}
            {...tourAttr('assign-live.cancel')}
          >
            Cancel
          </Button>
          <Button
            variant="outline"
            textCase="sentence"
            shape="xl"
            onClick={alert.onNewCopy}
            {...tourAttr('assign-live.new-copy')}
          >
            Assign a new copy
          </Button>
        </div>
      }
    >
      <p className="text-sm font-semibold text-slate-800 wrap-anywhere">
        {title}
      </p>
      <p className="mt-1 text-sm text-slate-600">
        {`This ${alert.noun} is already live for ${one ? 'this class' : 'these classes'}. ${verb} the existing assignment or assign a new copy.`}
      </p>
      <ul
        aria-label="Live classes"
        className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-300 bg-white"
      >
        {alert.classes.map((c, i) => (
          <li
            key={c.id}
            className="flex items-center gap-2 py-2 pl-3 pr-2 text-sm"
          >
            <span className="min-w-0 flex-1 font-semibold text-slate-800 wrap-anywhere">
              {c.name}
            </span>
            <Button
              size="sm"
              textCase="sentence"
              onClick={() => alert.onEdit(c.assignmentId)}
              aria-label={`${editLabel} for ${c.name}`}
              {...tourFieldAttr('assign-live.edit', 'assign', `row-${i + 1}`)}
              className="shrink-0"
            >
              {editLabel}
            </Button>
          </li>
        ))}
      </ul>
    </Modal>
  );
};

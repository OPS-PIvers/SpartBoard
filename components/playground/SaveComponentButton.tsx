// Format row button: names the selected layers and keeps them in My components.
import React, { useState } from 'react';
import { PackagePlus } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { FormatPopover, formatButtonClass } from './FormatPopover';
import { MAX_COMPONENT_NAME } from './savedComponents';

export type SaveComponentResult = 'saved' | 'failed' | 'too-large';

const NameForm: React.FC<{
  defaultName: string;
  onSave: (name: string) => Promise<SaveComponentResult>;
  close: () => void;
}> = ({ defaultName, onSave, close }) => {
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<SaveComponentResult | null>(null);
  const submit = async () => {
    if (busy || !name.trim()) return;
    setBusy(true);
    setFailed(null);
    const result = await onSave(name.trim());
    setBusy(false);
    if (result === 'saved') close();
    else setFailed(result);
  };
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-slate-600">Name</span>
        <input
          {...tourAttr('playground.save-component-name')}
          autoFocus
          value={name}
          maxLength={MAX_COMPONENT_NAME}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40"
        />
      </label>
      {failed && (
        <p role="alert" className="text-xs text-red-700">
          {failed === 'too-large'
            ? 'This component is too large to save. Select fewer layers.'
            : 'Couldn’t save this component. Try again.'}
        </p>
      )}
      <button
        {...tourAttr('playground.save-component-confirm')}
        type="submit"
        disabled={busy || !name.trim()}
        className="inline-flex h-9 items-center justify-center rounded-lg bg-brand-blue-primary px-4 text-sm font-semibold text-white hover:bg-brand-blue-dark focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light disabled:opacity-50"
      >
        {busy ? 'Saving' : 'Save'}
      </button>
    </form>
  );
};

export const SaveComponentButton: React.FC<{
  defaultName: string;
  onSave: (name: string) => Promise<SaveComponentResult>;
}> = ({ defaultName, onSave }) => (
  <FormatPopover
    label="Save as component"
    anchor={tourAttr('playground.save-component')}
    icon={PackagePlus}
    iconOnly
    width={260}
    buttonClassName={`${formatButtonClass} w-8 justify-center px-0`}
  >
    {(close) => (
      <NameForm defaultName={defaultName} onSave={onSave} close={close} />
    )}
  </FormatPopover>
);

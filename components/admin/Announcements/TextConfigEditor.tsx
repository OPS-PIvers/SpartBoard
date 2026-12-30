import React from 'react';

import { tourAttr } from '@/config/tourAnchors';
import { TextConfig } from '@/types';
import { DraftNumberField } from '@/components/admin/DraftNumberField';
import { TextAreaField } from '@/components/common/TextField';
import { markupToPlainText, plainTextToMarkup } from '@/utils/plainTextMarkup';

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));

export const TextConfigEditor: React.FC<{
  config: Partial<TextConfig>;
  onChange: (config: Partial<TextConfig>) => void;
}> = ({ config, onChange }) => {
  const content = config.content ?? '';
  const plainText = markupToPlainText(content);
  return (
    <div className="space-y-3">
      <div>
        <TextAreaField
          label="Message Content"
          anchor={tourAttr('admin.announcements.text-content')}
          value={plainText ?? content}
          onChange={(next) =>
            onChange({
              ...config,
              content: plainText === null ? next : plainTextToMarkup(next),
            })
          }
          className="[&_textarea]:h-28"
          resize="none"
          placeholder="Enter announcement message…"
        />
      </div>
      <div className="flex gap-3">
        <div className="flex-1">
          <label
            htmlFor="announcement-text-bg"
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            Background Color
          </label>
          <div className="flex items-center gap-2">
            <input
              id="announcement-text-bg"
              {...tourAttr('admin.announcements.text-bg-color')}
              type="color"
              value={config.bgColor ?? '#ffeb3b'}
              onChange={(e) => onChange({ ...config, bgColor: e.target.value })}
              className="w-10 h-8 border border-slate-300 rounded-sm cursor-pointer"
            />
            <span className="text-xs text-slate-500">
              {config.bgColor ?? '#ffeb3b'}
            </span>
          </div>
        </div>
        <div className="flex-1">
          <label
            htmlFor="announcement-text-size"
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            Font Size
          </label>
          <DraftNumberField
            id="announcement-text-size"
            {...tourAttr('admin.announcements.text-font-size')}
            min={10}
            max={72}
            value={config.fontSize ?? 18}
            onCommit={(n) =>
              onChange({ ...config, fontSize: clamp(Math.round(n), 10, 72) })
            }
            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary"
          />
        </div>
      </div>
    </div>
  );
};

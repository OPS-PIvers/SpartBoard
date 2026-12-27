import { tourFieldAttr } from '@/config/tourAnchors';
import React, { useId } from 'react';
import { LunchCountGlobalConfig } from '@/types';

interface LunchCountConfigurationPanelProps {
  config: LunchCountGlobalConfig | Record<string, unknown>;
  onChange: (newConfig: Record<string, unknown>) => void;
}

const LunchCountField: React.FC<{
  id: string;
  label: string;
  field: string;
  value: string;
  malformed: boolean;
  warning: string;
  placeholder: string;
  onChange: (value: string) => void;
}> = ({
  id,
  label,
  field,
  value,
  malformed,
  warning,
  placeholder,
  onChange,
}) => (
  <div>
    <label
      htmlFor={id}
      className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
    >
      {label}
    </label>
    <input
      id={id}
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value.trim())}
      className={`w-full px-2 py-1.5 text-xs font-mono border rounded focus:ring-1 outline-hidden ${
        malformed
          ? 'border-red-300 bg-red-50 focus:ring-red-500'
          : 'border-slate-300 focus:ring-brand-blue-primary'
      }`}
      placeholder={placeholder}
      {...tourFieldAttr('admin.widget-config.field', 'lunchCount', field)}
    />
    {malformed && (
      <p className="text-xxs text-red-600 font-bold mt-1">{warning}</p>
    )}
  </div>
);

export const LunchCountConfigurationPanel: React.FC<
  LunchCountConfigurationPanelProps
> = ({ config: rawConfig, onChange }) => {
  const fieldId = useId();
  const config = rawConfig as LunchCountGlobalConfig;

  const isSchumannIdMalformed =
    config.schumannSheetId && config.schumannSheetId.includes('/');
  const isIntermediateIdMalformed =
    config.intermediateSheetId && config.intermediateSheetId.includes('/');
  const isUrlMalformed =
    config.submissionUrl && !config.submissionUrl.startsWith('https://');

  return (
    <div className="space-y-4 p-4 bg-white rounded-lg border border-slate-200 shadow-xs">
      <h3 className="text-sm font-bold text-slate-800 mb-2 border-b pb-2">
        Lunch Count Configuration
      </h3>
      <p className="text-xxs text-slate-500 leading-tight">
        Found in the URL: docs.google.com/spreadsheets/d/<b>[ID]</b>/edit
      </p>

      <div className="space-y-3">
        <LunchCountField
          id={`${fieldId}-schumann-elementary-sheet-id`}
          label="Schumann Elementary — Sheet ID"
          field="schumannSheetId"
          value={config.schumannSheetId ?? ''}
          malformed={Boolean(isSchumannIdMalformed)}
          warning="Warning: Enter only the ID, not the full URL."
          placeholder="Schumann spreadsheet ID"
          onChange={(schumannSheetId) =>
            onChange({ ...config, schumannSheetId })
          }
        />
        <LunchCountField
          id={`${fieldId}-intermediate-school-sheet-id`}
          label="Intermediate School — Sheet ID"
          field="intermediateSheetId"
          value={config.intermediateSheetId ?? ''}
          malformed={Boolean(isIntermediateIdMalformed)}
          warning="Warning: Enter only the ID, not the full URL."
          placeholder="Intermediate spreadsheet ID"
          onChange={(intermediateSheetId) =>
            onChange({ ...config, intermediateSheetId })
          }
        />
        <LunchCountField
          id={`${fieldId}-submission-url-apps-script`}
          label="Submission URL (Apps Script)"
          field="submissionUrl"
          value={config.submissionUrl ?? ''}
          malformed={Boolean(isUrlMalformed)}
          warning="Warning: URL must start with https://"
          placeholder="https://script.google.com/macros/s/.../exec"
          onChange={(submissionUrl) => onChange({ ...config, submissionUrl })}
        />
      </div>
    </div>
  );
};

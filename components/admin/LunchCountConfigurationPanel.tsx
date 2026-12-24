import { tourFieldAttr } from '@/config/tourAnchors';
import React, { useId } from 'react';
import { LunchCountGlobalConfig } from '@/types';

interface LunchCountConfigurationPanelProps {
  config: LunchCountGlobalConfig | Record<string, unknown>;
  onChange: (newConfig: Record<string, unknown>) => void;
}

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
      <p className="text-xxs text-slate-400 leading-tight">
        Found in the URL: docs.google.com/spreadsheets/d/<b>[ID]</b>/edit
      </p>

      <div className="space-y-3">
        <div>
          <label
            htmlFor={`${fieldId}-schumann-elementary-sheet-id`}
            className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
          >
            Schumann Elementary — Sheet ID
          </label>
          <input
            id={`${fieldId}-schumann-elementary-sheet-id`}
            type="text"
            value={config.schumannSheetId ?? ''}
            onChange={(e) =>
              onChange({
                ...config,
                schumannSheetId: e.target.value.trim(),
              })
            }
            className={`w-full px-2 py-1.5 text-xs font-mono border rounded focus:ring-1 outline-hidden ${
              isSchumannIdMalformed
                ? 'border-red-300 bg-red-50 focus:ring-red-500'
                : 'border-slate-300 focus:ring-brand-blue-primary'
            }`}
            placeholder="Schumann spreadsheet ID"
            {...tourFieldAttr(
              'admin.widget-config.field',
              'lunchCount',
              'schumannSheetId'
            )}
          />
          {isSchumannIdMalformed && (
            <p className="text-xxs text-red-600 font-bold mt-1">
              Warning: Enter only the ID, not the full URL.
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor={`${fieldId}-intermediate-school-sheet-id`}
            className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
          >
            Intermediate School — Sheet ID
          </label>
          <input
            id={`${fieldId}-intermediate-school-sheet-id`}
            type="text"
            value={config.intermediateSheetId ?? ''}
            onChange={(e) =>
              onChange({
                ...config,
                intermediateSheetId: e.target.value.trim(),
              })
            }
            className={`w-full px-2 py-1.5 text-xs font-mono border rounded focus:ring-1 outline-hidden ${
              isIntermediateIdMalformed
                ? 'border-red-300 bg-red-50 focus:ring-red-500'
                : 'border-slate-300 focus:ring-brand-blue-primary'
            }`}
            placeholder="Intermediate spreadsheet ID"
            {...tourFieldAttr(
              'admin.widget-config.field',
              'lunchCount',
              'intermediateSheetId'
            )}
          />
          {isIntermediateIdMalformed && (
            <p className="text-xxs text-red-600 font-bold mt-1">
              Warning: Enter only the ID, not the full URL.
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor={`${fieldId}-submission-url-apps-script`}
            className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
          >
            Submission URL (Apps Script)
          </label>
          <input
            id={`${fieldId}-submission-url-apps-script`}
            type="text"
            value={config.submissionUrl ?? ''}
            onChange={(e) =>
              onChange({
                ...config,
                submissionUrl: e.target.value.trim(),
              })
            }
            className={`w-full px-2 py-1.5 text-xs font-mono border rounded focus:ring-1 outline-hidden ${
              isUrlMalformed
                ? 'border-red-300 bg-red-50 focus:ring-red-500'
                : 'border-slate-300 focus:ring-brand-blue-primary'
            }`}
            placeholder="https://script.google.com/macros/s/.../exec"
            {...tourFieldAttr(
              'admin.widget-config.field',
              'lunchCount',
              'submissionUrl'
            )}
          />
          {isUrlMalformed && (
            <p className="text-xxs text-red-600 font-bold mt-1">
              Warning: URL must start with https://
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

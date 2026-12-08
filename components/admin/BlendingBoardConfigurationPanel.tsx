import React from 'react';
import { TextField } from '@/components/common/TextField';
import { BlendingBoardGlobalConfig } from '@/types';
import { tourFieldAttr } from '@/config/tourAnchors';

interface BlendingBoardConfigurationPanelProps {
  config: BlendingBoardGlobalConfig;
  onChange: (newConfig: BlendingBoardGlobalConfig) => void;
}

export const BlendingBoardConfigurationPanel: React.FC<
  BlendingBoardConfigurationPanelProps
> = ({ config, onChange }) => {
  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor="blending-board-url"
          className="text-xxs font-bold text-slate-500 uppercase mb-2 block"
        >
          Embed URL
        </label>
        <TextField
          id="blending-board-url"
          anchor={tourFieldAttr(
            'admin.widget-config.field',
            'blending-board',
            'url'
          )}
          type="url"
          value={config.url ?? ''}
          onChange={(v) => onChange({ ...config, url: v })}
          onBlur={(e) => onChange({ ...config, url: e.target.value.trim() })}
          placeholder="https://research.dwi.ufl.edu/op.n/file/bca9ju45kvvrvoan/?embed"
        />
        <p className="text-xxs text-slate-400 mt-1">
          Must be an https link that allows embedding.
        </p>
      </div>
    </div>
  );
};

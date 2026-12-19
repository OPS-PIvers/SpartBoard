import React from 'react';
import { TextField } from '@/components/common/TextField';
import { CarRiderProGlobalConfig } from '@/types';
import { tourFieldAttr } from '@/config/tourAnchors';

interface CarRiderConfigurationPanelProps {
  config: CarRiderProGlobalConfig;
  onChange: (newConfig: CarRiderProGlobalConfig) => void;
}

export const CarRiderConfigurationPanel: React.FC<
  CarRiderConfigurationPanelProps
> = ({ config, onChange }) => {
  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor="car-rider-pro-url"
          className="text-xxs font-bold text-slate-500 uppercase mb-2 block"
        >
          District Portal URL
        </label>
        <TextField
          id="car-rider-pro-url"
          anchor={tourFieldAttr(
            'admin.widget-config.field',
            'car-rider-pro',
            'url'
          )}
          type="url"
          value={config.url ?? ''}
          onChange={(v) => onChange({ ...config, url: v })}
          placeholder="https://carriderpro.com/login/your-district"
        />
      </div>
    </div>
  );
};

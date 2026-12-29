import React, { useId } from 'react';
import { TextField } from '@/components/common/TextField';
import { useBuildingDefaults } from '@/hooks/useBuildingDefaults';
import { BuildingSelector } from './BuildingSelector';
import { QRGlobalConfig } from '@/types';
import { QrCode, Link, Palette } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { tourFieldAttr } from '@/config/tourAnchors';
import { toQrHex } from '@/components/widgets/QRWidget/qrColors';
import { HexColorField } from './HexColorField';
import { fieldClass } from '@/components/common/fieldStyles';

import { SectionLabel } from '@/components/common/SectionLabel';
const SWATCH_CLASS =
  'w-8 h-8 rounded-sm border border-slate-200 cursor-pointer p-0.5 bg-white shrink-0';
interface QRConfigurationPanelProps {
  config: QRGlobalConfig;
  onChange: (newConfig: QRGlobalConfig) => void;
}

export const QRConfigurationPanel: React.FC<QRConfigurationPanelProps> = ({
  config,
  onChange,
}) => {
  const fieldId = useId();

  const {
    selectedBuildingId,
    setSelectedBuildingId,
    current: currentBuildingConfig,
    update: handleUpdateBuilding,
  } = useBuildingDefaults(config, onChange, (buildingId) => ({
    buildingId,
  }));

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building QR Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-5">
        {/* Default URL */}
        <div className="space-y-2">
          <label
            htmlFor={`${fieldId}-default-url`}
            className="text-xxs font-bold text-slate-700 uppercase flex items-center gap-1.5"
          >
            <Link className="w-3.5 h-3.5 text-slate-400" /> Default URL
          </label>
          <TextField
            id={`${fieldId}-default-url`}
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'qr',
              'defaultUrl'
            )}
            value={currentBuildingConfig.defaultUrl ?? ''}
            onChange={(v) =>
              handleUpdateBuilding({
                defaultUrl: v || undefined,
              })
            }
            placeholder="e.g. https://google.com"
          />
        </div>

        {/* Global Branding (Admin Only) */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
            <Palette className="w-4 h-4 text-brand-blue-primary" />
            <SectionLabel as="h4" size="xs" tone="ink" space="none">
              Locked colors
            </SectionLabel>
          </div>
          <p className="text-xxs text-slate-500 leading-relaxed">
            Teachers can&apos;t change these.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Foreground Color */}
            <div className="space-y-2">
              <label
                htmlFor={`${fieldId}-qr-color`}
                className="text-xxs font-bold text-slate-600 uppercase"
              >
                QR Code Color
              </label>
              <HexColorField
                id={`${fieldId}-qr-color`}
                ariaLabel="QR Code Color"
                value={currentBuildingConfig.qrColor}
                fallback="#000000"
                onChange={(qrColor) => handleUpdateBuilding({ qrColor })}
                swatchClassName={SWATCH_CLASS}
                inputClassName={`flex-1 min-w-0 ${fieldClass({ size: 'xs', variant: 'mono', fullWidth: false })}`}
                anchors={{
                  swatch: tourFieldAttr(
                    'admin.widget-config.field',
                    'qr',
                    'qrColor'
                  ),
                  input: tourFieldAttr(
                    'admin.widget-config.field',
                    'qr',
                    'qrColorText'
                  ),
                  clear: tourFieldAttr(
                    'admin.widget-config.field',
                    'qr',
                    'clearQrColor'
                  ),
                }}
              />
            </div>

            {/* Background Color */}
            <div className="space-y-2">
              <label
                htmlFor={`${fieldId}-background-color`}
                className="text-xxs font-bold text-slate-600 uppercase"
              >
                Background Color
              </label>
              <HexColorField
                id={`${fieldId}-background-color`}
                ariaLabel="Background Color"
                value={currentBuildingConfig.qrBgColor}
                fallback="#ffffff"
                onChange={(qrBgColor) => handleUpdateBuilding({ qrBgColor })}
                swatchClassName={SWATCH_CLASS}
                inputClassName={`flex-1 min-w-0 ${fieldClass({ size: 'xs', variant: 'mono', fullWidth: false })}`}
                anchors={{
                  swatch: tourFieldAttr(
                    'admin.widget-config.field',
                    'qr',
                    'qrBgColor'
                  ),
                  input: tourFieldAttr(
                    'admin.widget-config.field',
                    'qr',
                    'qrBgColorText'
                  ),
                  clear: tourFieldAttr(
                    'admin.widget-config.field',
                    'qr',
                    'clearQrBgColor'
                  ),
                }}
              />
            </div>
          </div>

          <div className="mt-4 p-3 bg-slate-50 border border-slate-100 rounded-lg flex gap-4 items-center justify-center">
            <div
              className="w-20 h-20 rounded-sm shadow-xs border border-slate-200 flex items-center justify-center"
              style={{
                backgroundColor: `#${toQrHex(currentBuildingConfig.qrBgColor, 'ffffff')}`,
              }}
            >
              <QrCode
                className="w-16 h-16"
                style={{
                  color: `#${toQrHex(currentBuildingConfig.qrColor, '000000')}`,
                }}
              />
            </div>
            <div className="text-xs text-slate-500 font-medium italic">
              Branding preview
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
};

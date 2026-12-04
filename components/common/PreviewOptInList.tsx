import React from 'react';
import { useTranslation } from 'react-i18next';
import { Toggle } from '@/components/common/Toggle';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { PreviewOptIn } from '@/hooks/usePreviewOptIns';
import type { GlobalFeature } from '@/types';

interface PreviewOptInListProps {
  items: PreviewOptIn[];
  onChange: (featureId: GlobalFeature, optIn: boolean, listed: boolean) => void;
  /** Widget settings use the shorter name, since the drawer already names the widget. */
  shortNames?: boolean;
  /** Anchor scope: the widget type, or 'profile'. */
  anchorScope: string;
}

// One switch per preview a teacher may join; shared by widget settings and Profile & Settings.
export const PreviewOptInList: React.FC<PreviewOptInListProps> = ({
  items,
  onChange,
  shortNames = false,
  anchorScope,
}) => {
  const { t } = useTranslation();
  if (items.length === 0) return null;
  return (
    <div className="divide-y divide-slate-200 border-y border-slate-200">
      {items.map((item) => {
        const def = FEATURE_DEFAULTS[item.featureId];
        const name = (shortNames ? def.modalLabel : undefined) ?? def.label;
        return (
          <div key={item.featureId} className="py-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-700">{name}</p>
                <p className="text-xs text-slate-500">{def.description}</p>
              </div>
              <Toggle
                size="sm"
                checked={item.joined}
                disabled={item.busy}
                label={name}
                anchor={tourFieldAttr(
                  'previews.opt-in',
                  anchorScope,
                  item.featureId
                )}
                onChange={(on) => onChange(item.featureId, on, item.listed)}
              />
            </div>
            {item.failed && (
              <p role="alert" className="mt-1 text-xs text-brand-red-primary">
                {t('settings.previews.failed', {
                  defaultValue: "Couldn't change this preview. Try again.",
                })}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
};

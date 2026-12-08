import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { logError } from '@/utils/logError';
import {
  ArrowRight,
  ArrowDownRight,
  ArrowDown,
  ArrowDownLeft,
} from 'lucide-react';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { isCustomBackground } from '@/utils/backgrounds';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

const GRADIENT_DIRECTIONS = [
  { angle: '90deg', labelKey: 'backgrounds.directionRight', icon: ArrowRight },
  {
    angle: '135deg',
    labelKey: 'backgrounds.directionDownRight',
    icon: ArrowDownRight,
  },
  { angle: '180deg', labelKey: 'backgrounds.directionDown', icon: ArrowDown },
  {
    angle: '225deg',
    labelKey: 'backgrounds.directionDownLeft',
    icon: ArrowDownLeft,
  },
] as const;

interface BackgroundsCustomGradientPickerProps {
  activeBackground?: string;
}

export const BackgroundsCustomGradientPicker: React.FC<
  BackgroundsCustomGradientPickerProps
> = ({ activeBackground }) => {
  const { t } = useTranslation();
  const { setBackground } = useDashboard();
  const { recordRecentBackground } = useAuth();
  const [color1, setColor1] = useState('#3b82f6');
  const [color2, setColor2] = useState('#8b5cf6');
  const [angle, setAngle] = useState('135deg');

  // Sync from active custom gradient using the "adjusting state while rendering"
  // pattern (https://react.dev/reference/react/useState#storing-information-from-previous-renders)
  // recommended in CLAUDE.md for prop-derived state resets — cheaper than a
  // useEffect round-trip and avoids the post-commit flicker. The `setState`
  // calls below are React-safe in this pattern; we defer the `logError`
  // side effect with `queueMicrotask` so render itself stays pure.
  const activeCustomValue =
    activeBackground && isCustomBackground(activeBackground)
      ? activeBackground.slice('custom:'.length)
      : '';
  const [prev, setPrev] = useState(activeCustomValue);
  if (activeCustomValue !== prev) {
    setPrev(activeCustomValue);
    const m = activeCustomValue.match(
      /^linear-gradient\(\s*([^,]+?)\s*,\s*(#[0-9a-fA-F]{3,8})\s*,\s*(#[0-9a-fA-F]{3,8})\s*\)$/
    );
    if (m?.[1] && m[2] && m[3]) {
      setAngle(m[1].trim());
      setColor1(m[2]);
      setColor2(m[3]);
    } else if (activeCustomValue.startsWith('linear-gradient(')) {
      // Defer past the render phase so we don't introduce an
      // observable side effect during render. The error is informational —
      // the picker stays on its previous values either way.
      const unparseable = activeCustomValue;
      queueMicrotask(() => {
        logError(
          'BackgroundsCustomGradientPicker.sync',
          new Error('Could not parse saved gradient'),
          { value: unparseable }
        );
      });
    }
  }

  const gradientValue = `linear-gradient(${angle}, ${color1}, ${color2})`;
  const isActive = activeCustomValue === gradientValue;

  const applyCustomGradient = () => {
    const id = `custom:${gradientValue}`;
    setBackground(id);
    recordRecentBackground(id).catch((err) => {
      logError('BackgroundsCustomGradientPicker.apply.recordRecent', err);
    });
  };

  return (
    <div className="flex flex-col gap-3 p-3 rounded-lg border border-slate-200 bg-white">
      <SectionLabel as="span" block={false}>
        {t('backgrounds.customGradient', { defaultValue: 'Custom Gradient' })}
      </SectionLabel>

      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-xxs font-bold text-slate-500">
            {t('backgrounds.gradientStart', { defaultValue: 'Start' })}
          </span>
          <input
            {...tourAttr('backgrounds.gradient-start')}
            type="color"
            value={color1}
            onChange={(e) => setColor1(e.target.value)}
            className="w-full h-10 rounded-md border border-slate-200 bg-white cursor-pointer"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xxs font-bold text-slate-500">
            {t('backgrounds.gradientEnd', { defaultValue: 'End' })}
          </span>
          <input
            {...tourAttr('backgrounds.gradient-end')}
            type="color"
            value={color2}
            onChange={(e) => setColor2(e.target.value)}
            className="w-full h-10 rounded-md border border-slate-200 bg-white cursor-pointer"
          />
        </label>
      </div>

      <div className="flex items-center gap-1">
        {GRADIENT_DIRECTIONS.map((d, i) => {
          const Icon = d.icon;
          const active = angle === d.angle;
          return (
            <button
              key={d.angle}
              {...tourFieldAttr(
                'backgrounds.gradient-direction',
                'backgrounds',
                `row-${i + 1}`
              )}
              type="button"
              onClick={() => setAngle(d.angle)}
              aria-label={t(d.labelKey)}
              className={`flex-1 p-2 rounded-md transition-colors ${
                active
                  ? 'bg-brand-blue-primary text-white'
                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
              }`}
            >
              <Icon size={14} className="mx-auto" />
            </button>
          );
        })}
      </div>

      <div
        className="h-10 rounded-md border border-slate-200"
        style={{ background: gradientValue }}
      />

      <button
        {...tourAttr('backgrounds.gradient-apply')}
        type="button"
        onClick={applyCustomGradient}
        disabled={isActive}
        className="px-3 py-1.5 text-xxs font-bold uppercase tracking-wider bg-brand-blue-primary text-white rounded-md hover:bg-brand-blue-dark disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isActive
          ? t('backgrounds.applied', { defaultValue: 'Applied' })
          : t('backgrounds.apply', { defaultValue: 'Apply' })}
      </button>
    </div>
  );
};

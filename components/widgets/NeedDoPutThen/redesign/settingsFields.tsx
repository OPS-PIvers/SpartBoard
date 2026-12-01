import React, { useState } from 'react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import type {
  NeedDoPutThenConfig,
  NeedDoPutThenSectionId,
  NeedDoPutThenSectionStyle,
} from '@/types';
import { Toggle } from '@/components/common/Toggle';
import { ColorPresetPicker } from '@/components/common/ColorPresetPicker';
import { FONT_COLOR_PRESETS } from '@/config/widgetAppearance';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import {
  readStarterItems,
  STARTER_ITEMS_PRESET_KEY,
  toStarterItemsWrite,
} from '@/utils/widgetSettingsDefaults';
import {
  DEFAULT_SECTION_TITLES,
  MAX_TITLE_LENGTH,
  SECTION_ORDER,
} from './sections';

const translate = (
  ctx: CustomRenderCtx,
  leaf: string,
  options?: Record<string, unknown>
) => ctx.t(`widgetSettings.need-do-put-then.${leaf}`, options);

const SectionRow: React.FC<{
  ctx: CustomRenderCtx;
  id: NeedDoPutThenSectionId;
}> = ({ ctx, id }) => {
  const config = ctx.config as NeedDoPutThenConfig;
  const style: NeedDoPutThenSectionStyle = config.sections?.[id] ?? {};
  const name = DEFAULT_SECTION_TITLES[id];

  const write = (patch: NeedDoPutThenSectionStyle) => {
    const next: NeedDoPutThenSectionStyle = { ...style, ...patch };
    for (const key of Object.keys(next) as (keyof NeedDoPutThenSectionStyle)[])
      if (next[key] === undefined) delete next[key];
    ctx.updateConfig({ sections: { ...(config.sections ?? {}), [id]: next } });
  };

  return (
    <div className="flex flex-col gap-2 border-b border-slate-200 py-3 last:border-b-0">
      <div className="flex items-center gap-3">
        <input
          type="text"
          {...tourFieldAttr(
            'widget-settings.need-do-put-then.section-title',
            ctx.widget.type,
            id
          )}
          value={style.title ?? ''}
          onChange={(event) =>
            write({ title: event.target.value || undefined })
          }
          placeholder={name}
          maxLength={MAX_TITLE_LENGTH}
          aria-label={translate(ctx, 'sectionTitleLabel', { column: name })}
          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-sm font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary"
        />
        <span className="shrink-0 text-xs font-semibold text-slate-600">
          {translate(ctx, 'showTitle')}
        </span>
        <Toggle
          size="sm"
          checked={style.showTitle !== false}
          onChange={(checked) =>
            write({ showTitle: checked ? undefined : false })
          }
          label={translate(ctx, 'showTitleLabel', { column: name })}
          anchor={tourFieldAttr(
            'widget-settings.need-do-put-then.section-show-title',
            ctx.widget.type,
            id
          )}
        />
      </div>
      <div
        {...tourFieldAttr(
          'widget-settings.need-do-put-then.section-color',
          ctx.widget.type,
          id
        )}
      >
        <ColorPresetPicker
          label={translate(ctx, 'sectionColorLabel', { column: name })}
          hideLabel
          presets={FONT_COLOR_PRESETS}
          value={style.color}
          fallback={(ctx.config as NeedDoPutThenConfig).fontColor ?? '#1e293b'}
          onChange={(hex) => write({ color: hex })}
          onClear={() => write({ color: undefined })}
          clearLabel={translate(ctx, 'defaultColor')}
        />
      </div>
    </div>
  );
};

export const SectionsField: React.FC<{ ctx: CustomRenderCtx }> = ({ ctx }) => (
  <div
    id={ctx.id}
    role="group"
    aria-labelledby={ctx.labelId}
    aria-describedby={ctx.describedBy}
    className="flex flex-col"
  >
    {SECTION_ORDER.map((id) => (
      <SectionRow key={id} ctx={ctx} id={id} />
    ))}
  </div>
);

export const StarterItemsField: React.FC<{ ctx: CustomRenderCtx }> = ({
  ctx,
}) => {
  const { savedWidgetPresets, saveWidgetPreset } = useAuth();
  const [justSaved, setJustSaved] = useState(false);
  const saved = readStarterItems(savedWidgetPresets);

  const save = () => {
    saveWidgetPreset(ctx.widget.type, {
      [STARTER_ITEMS_PRESET_KEY]: toStarterItemsWrite(ctx.config),
    });
    setJustSaved(true);
  };

  const useSaved = () => {
    if (!saved) return;
    ctx.updateConfig(saved);
    setJustSaved(false);
  };

  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
      className="flex flex-col gap-2"
    >
      <p className="text-xs text-slate-500">
        {translate(ctx, 'starterItemsHint')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          {...tourFieldAttr(
            'widget-settings.need-do-put-then.save-starting-items',
            ctx.widget.type,
            'starterItems'
          )}
          onClick={save}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:border-brand-blue-primary hover:text-brand-blue-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          {justSaved
            ? translate(ctx, 'starterItemsSaved')
            : translate(ctx, 'saveStarterItems')}
        </button>
        <button
          type="button"
          {...tourFieldAttr(
            'widget-settings.need-do-put-then.use-starting-items',
            ctx.widget.type,
            'starterItems'
          )}
          onClick={useSaved}
          disabled={!saved}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:border-brand-blue-primary hover:text-brand-blue-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          {translate(ctx, 'useStarterItems')}
        </button>
      </div>
    </div>
  );
};

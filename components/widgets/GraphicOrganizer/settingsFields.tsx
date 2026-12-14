import React from 'react';
import { useAuth } from '@/context/useAuth';
import { useWidgetBuildingId } from '@/hooks/useWidgetBuildingId';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import type { GraphicOrganizerConfig, GraphicOrganizerTemplate } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';

const BUILT_IN_TEMPLATES = [
  { value: 'frayer', label: 'frayer' },
  { value: 't-chart', label: 'tChart' },
  { value: 'venn', label: 'venn' },
  { value: 'kwl', label: 'kwl' },
  { value: 'cause-effect', label: 'causeEffect' },
] as const;

export const GraphicOrganizerTemplateField: React.FC<{
  ctx: CustomRenderCtx;
}> = ({ ctx }) => {
  const { featurePermissions } = useAuth();
  const buildingId = useWidgetBuildingId(ctx.widget) ?? 'global';
  const featureConfig = featurePermissions.find(
    (permission) => permission.widgetType === 'graphic-organizer'
  )?.config;
  const buildingsConfig = (featureConfig?.buildings ?? {}) as Record<
    string,
    { templates?: GraphicOrganizerTemplate[] }
  >;
  const customTemplates = buildingsConfig[buildingId]?.templates ?? [];
  const config = ctx.config as unknown as GraphicOrganizerConfig;

  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
    >
      <Select
        id={`${ctx.id}-select`}
        size="sm"
        value={config.templateType}
        onChange={(templateType) => ctx.updateConfig({ templateType })}
        aria-labelledby={ctx.labelId}
        anchor={tourAttr(
          'widget-settings.graphic-organizer.template',
          ctx.widget.id,
          ctx.widget.type
        )}
        options={[
          ...BUILT_IN_TEMPLATES.map((template) => ({
            value: template.value,
            label: ctx.t(`widgetSettings.graphic-organizer.${template.label}`),
          })),
          ...(customTemplates.length > 0
            ? [
                {
                  group: ctx.t(
                    'widgetSettings.graphic-organizer.customTemplates'
                  ),
                  options: customTemplates.map((template) => ({
                    value: template.id,
                    label: template.name,
                  })),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
};

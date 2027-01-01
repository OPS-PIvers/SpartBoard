import type { WidgetType } from '@/types';
import { RETIRED_TOOLS, TOOLS } from '@/config/tools';

const baseLabels: Record<string, string> = [...TOOLS, ...RETIRED_TOOLS].reduce(
  (acc, tool) => {
    acc[tool.type] = tool.label;
    return acc;
  },
  {} as Record<string, string>
);

const PROGRAMMATIC_WIDGET_LABELS: Partial<Record<WidgetType, string>> = {
  sticker: 'Sticker (overlay)',
  'catalyst-instruction': 'Catalyst Instruction',
  'catalyst-visual': 'Catalyst Visual',
  mathTool: 'Math Tool',
  onboarding: 'Onboarding',
  'custom-widget': 'Custom Widget',
  'blooms-detail': "Bloom's Detail",
  'ai-responsible-use-card': 'AI Responsible Use Card',
};

export const WIDGET_LABELS: Record<string, string> = {
  ...baseLabels,
  ...PROGRAMMATIC_WIDGET_LABELS,
};

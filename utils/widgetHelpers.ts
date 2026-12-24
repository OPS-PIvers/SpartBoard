import React from 'react';
import {
  WidgetData,
  WidgetType,
  WidgetConfig,
  CatalystInstructionConfig,
  CatalystVisualConfig,
  QuizConfig,
  WidgetOutput,
  WidgetLayout,
  FeaturePermission,
} from '@/types';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { findToolForMinimized } from '@/config/tools';
import { scrubWidgetsPII } from '@/utils/dashboardPII';

export const isWidgetLayout = (
  output: WidgetOutput
): output is WidgetLayout => {
  return (
    typeof output === 'object' &&
    output !== null &&
    'content' in output &&
    !React.isValidElement(output)
  );
};

const wordsFromId = (id: string): string =>
  id
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[-\s]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

export const getTitle = (
  widget: WidgetData,
  permission?: FeaturePermission | null
): string => {
  if (widget.customTitle) return widget.customTitle;
  const adminName = permission?.displayName?.trim();
  if (adminName) return adminName;

  if (widget.type === 'sticker') return 'Sticker';
  if (widget.type === 'catalyst-instruction') {
    const cfg = widget.config as CatalystInstructionConfig;
    return `Guide: ${cfg.title ?? 'Instruction Guide'}`;
  }
  if (widget.type === 'catalyst-visual') {
    const cfg = widget.config as CatalystVisualConfig;
    return cfg.title ?? 'Visual Anchor';
  }
  if (widget.type === 'quiz') {
    const cfg = widget.config as QuizConfig;
    return cfg.selectedQuizTitle ? `Quiz: ${cfg.selectedQuizTitle}` : 'Quiz';
  }
  if (widget.type === 'review') {
    const cfg = widget.config as QuizConfig;
    return cfg.selectedQuizTitle
      ? `Review: ${cfg.selectedQuizTitle}`
      : 'Review';
  }
  return findToolForMinimized(widget.type)?.label ?? wordsFromId(widget.type);
};

export const getDefaultWidgetConfig = (type: WidgetType): WidgetConfig => {
  const config = WIDGET_DEFAULTS[type].config ?? {};
  return structuredClone(config);
};

export const createBoardSnapshot = (
  widgets: WidgetData[]
): Omit<WidgetData, 'id'>[] => {
  return scrubWidgetsPII(widgets).map((w) => {
    const { id: _id, ...rest } = w;
    return {
      ...rest,
      config: structuredClone(rest.config),
    };
  });
};

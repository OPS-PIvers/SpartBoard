import React from 'react';
import { WidgetData, BloomsTaxonomyConfig } from '@/types';
import { BloomsQuestionStarters } from './QuestionStarters.tsx';

export const BloomsTaxonomyWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const config = widget.config as BloomsTaxonomyConfig;

  return (
    <BloomsQuestionStarters
      widgetType={widget.type}
      cardColor={config.cardColor}
      cardOpacity={config.cardOpacity}
    />
  );
};

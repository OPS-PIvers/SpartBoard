import React from 'react';
import type { WidgetData } from '@/types';
import { useAuth } from '@/context/useAuth';
import { NeedDoPutThenWidget as LegacyNeedDoPutThenWidget } from './Widget';
import { NeedDoPutThenRedesign } from './redesign/RedesignedWidget';

export const NeedDoPutThenWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { canAccessFeature } = useAuth();
  return canAccessFeature('need-do-put-then-redesign') ? (
    <NeedDoPutThenRedesign widget={widget} />
  ) : (
    <LegacyNeedDoPutThenWidget widget={widget} />
  );
};

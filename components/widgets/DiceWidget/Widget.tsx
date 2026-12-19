import React, { useContext } from 'react';
import type { WidgetData } from '@/types';
import { AuthContext } from '@/context/AuthContextValue';
import { ClassicDiceWidget } from './ClassicWidget';
import { ChanceWidget } from './chance/ChanceWidget';

export const DiceWidget: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const auth = useContext(AuthContext);
  return auth?.canAccessFeature('dice-modes') ? (
    <ChanceWidget widget={widget} />
  ) : (
    <ClassicDiceWidget widget={widget} />
  );
};

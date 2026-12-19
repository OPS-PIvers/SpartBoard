import React from 'react';
import { useWidgetAccent, widgetAccentVars } from './widgetAccentContext';

export const WidgetAccentScope: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const accent = useWidgetAccent();
  if (!accent) return <>{children}</>;
  return (
    <div className="contents" style={widgetAccentVars(accent)}>
      {children}
    </div>
  );
};

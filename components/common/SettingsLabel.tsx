import React, { ReactNode, useContext } from 'react';
import { LucideIcon } from 'lucide-react';
import {
  SettingsLabelToneContext,
  SettingsLabelTone,
} from './SettingsLabelToneContext';
import { SectionLabel } from './SectionLabel';

interface SettingsLabelProps {
  children: ReactNode;
  icon?: LucideIcon | React.ElementType;
  className?: string;
  htmlFor?: string;
  // 'span' renders a heading for a group of sibling controls (checkbox/chip groups) — a bare <label> would be orphaned; pair with role="group" + aria-labelledby={id}.
  as?: 'label' | 'span';
  id?: string;
  tone?: SettingsLabelTone;
}

export const SettingsLabel: React.FC<SettingsLabelProps> = ({
  children,
  icon,
  className,
  htmlFor,
  as = 'label',
  id,
  tone,
}) => {
  const contextTone = useContext(SettingsLabelToneContext);
  const resolvedTone = tone ?? contextTone;
  return (
    <SectionLabel
      as={as}
      htmlFor={htmlFor}
      id={id}
      icon={icon}
      className={className}
      weight="black"
      tone={resolvedTone === 'drawer' ? 'strong' : 'faint'}
      space="md"
    >
      {children}
    </SectionLabel>
  );
};

import React, { ReactNode } from 'react';
import { LucideIcon } from 'lucide-react';
import { SectionLabel } from './SectionLabel';

interface SettingsLabelProps {
  children: ReactNode;
  icon?: LucideIcon | React.ElementType;
  className?: string;
  htmlFor?: string;
  as?: 'label' | 'span';
  id?: string;
  tone?: 'default' | 'drawer';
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
  return (
    <SectionLabel
      as={as}
      htmlFor={htmlFor}
      id={id}
      icon={icon}
      className={className}
      weight="black"
      tone={tone === 'drawer' ? 'strong' : 'faint'}
      space="md"
    >
      {children}
    </SectionLabel>
  );
};

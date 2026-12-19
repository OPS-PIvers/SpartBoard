import React from 'react';
import { Rocket } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SectionLabel } from '@/components/common/SectionLabel';

interface HeaderProps {
  allDone: boolean;
}

export const Header: React.FC<HeaderProps> = ({ allDone }) => {
  const { t } = useTranslation();

  return (
    <div
      className="flex items-center bg-brand-blue-primary shrink-0"
      style={{
        padding: 'min(10px, 2.5cqmin) min(14px, 3cqmin)',
        gap: 'min(8px, 2cqmin)',
      }}
    >
      <Rocket
        style={{
          width: 'min(18px, 5cqmin)',
          height: 'min(18px, 5cqmin)',
          color: 'white',
          flexShrink: 0,
        }}
      />
      <SectionLabel
        as="span"
        size="inherit"
        weight="black"
        tone="white"
        block={false}
        style={{
          fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {t('widgets.onboarding.title')}
      </SectionLabel>
      {allDone && (
        <span
          className="ml-auto bg-white/20 text-white rounded-full font-bold"
          style={{
            fontSize: 'calc(min(9px, 2.8cqmin) * var(--widget-text-scale, 1))',
            padding: 'min(2px, 0.6cqmin) min(6px, 1.5cqmin)',
          }}
        >
          {t('widgets.onboarding.allDone')}
        </span>
      )}
    </div>
  );
};

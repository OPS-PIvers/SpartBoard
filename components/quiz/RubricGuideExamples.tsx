import React from 'react';
import { useTranslation } from 'react-i18next';
import { SectionLabel } from '@/components/common/SectionLabel';

export const RubricGuideExamples: React.FC<{
  examples: string[];
}> = ({ examples }) => {
  const { t } = useTranslation();
  const shown = examples.map((e) => e.trim()).filter(Boolean);
  if (shown.length === 0) return null;
  return (
    <div className="mt-2 rounded-md px-2.5 py-2 bg-slate-100">
      <SectionLabel
        as="p"
        size="micro"
        tracking="wider"
        tone="muted"
        space="none"
      >
        {t('rubricGuide.examples', 'Example responses')}
      </SectionLabel>
      {shown.map((example, i) => (
        <React.Fragment key={i}>
          {i > 0 && (
            <SectionLabel
              as="p"
              size="micro"
              tracking="wider"
              tone="muted"
              space="none"
            >
              {t('rubricGuide.or', 'or')}
            </SectionLabel>
          )}
          <p className="text-xs italic leading-relaxed whitespace-pre-line text-slate-700">
            “{example}”
          </p>
        </React.Fragment>
      ))}
    </div>
  );
};

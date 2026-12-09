// S17: who last changed each shared accommodation, shown to the teacher and support staff (never to students).
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { SupportAccommodationKey } from '@/utils/supportStaff/contract';
import type { ChangesByKey } from '@/utils/supportStaff/sharedAccommodations';
import { SectionLabel } from '@/components/common/SectionLabel';

const LABELS: Record<SupportAccommodationKey, string> = {
  answerChoices: 'Answer choices',
  modifiedQuestions: 'Modified questions',
  modificationLevel: 'Modification level',
  timeMultiplier: 'Time limit',
  readAloud: 'Read aloud',
  speechToText: 'Speech to text',
  language: 'Language',
  supports: 'Supports',
  blockCopyPaste: 'Copy, paste and print',
  tabWarningThreshold: 'Auto-submit after tab switches',
  tabAwayLimit: 'Auto-submit if away too long',
};

export const AccommodationChanges: React.FC<{ changes: ChangesByKey }> = ({
  changes,
}) => {
  const { t, i18n } = useTranslation();
  const rows = (Object.keys(LABELS) as SupportAccommodationKey[])
    .map((key) => ({ key, change: changes[key] }))
    .filter(
      (
        r
      ): r is {
        key: SupportAccommodationKey;
        change: NonNullable<typeof r.change>;
      } => !!r.change
    );
  if (rows.length === 0) return null;
  const date = new Intl.DateTimeFormat(i18n.language, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <section className="pt-3">
      <SectionLabel as="div" tone="faint" space="none" className="pb-0.5 pt-1">
        {t('supportStaff.accommodations.changesHeading', {
          defaultValue: 'Last changed by',
        })}
      </SectionLabel>
      <ul className="divide-y divide-slate-200">
        {rows.map(({ key, change }) => (
          <li key={key} className="flex flex-col gap-0.5 py-2 text-sm">
            <span className="font-semibold text-slate-700">
              {t(`supportStaff.accommodations.setting.${key}`, {
                defaultValue: LABELS[key],
              })}
            </span>
            <span className="min-w-0 text-slate-500">
              <span className="break-all">{change.byEmail}</span>
              {' · '}
              <span className="whitespace-nowrap">
                {date.format(change.at)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
};

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, HandHeart } from 'lucide-react';
import { BadgePopover } from '@/components/common/BadgePopover';
import { copyText } from '@/utils/copyText';
import type { SupportContact } from './useRosterSupportContacts';
import { SectionLabel } from '@/components/common/SectionLabel';

interface SupportContactButtonProps {
  studentName: string;
  contacts: SupportContact[];
}

/** Icon beside a student's name that lists their support staff with a copy button for each email. */
export const SupportContactButton: React.FC<SupportContactButtonProps> = ({
  studentName,
  contacts,
}) => {
  const { t } = useTranslation();
  const heading = t('sidebar.classes.supportStaff', {
    defaultValue: 'Support staff',
  });
  return (
    <BadgePopover
      triggerLabel={t('sidebar.classes.supportStaffFor', {
        defaultValue: 'Support staff for {{name}}',
        name: studentName,
      })}
      dialogLabel={heading}
      triggerClassName="touch-target-expand rounded-md!"
      panel={
        <div className="flex flex-col gap-1">
          <SectionLabel as="p" space="none">
            {heading}
          </SectionLabel>
          <ul className="divide-y divide-slate-200/70">
            {contacts.map((c) => (
              <ContactRow key={c.email} contact={c} />
            ))}
          </ul>
        </div>
      }
    >
      <span
        className="flex h-7 w-7 items-center justify-center rounded-md text-brand-blue-primary hover:bg-brand-blue-lighter"
        title={heading}
      >
        <HandHeart size={16} aria-hidden="true" />
      </span>
    </BadgePopover>
  );
};

const ContactRow: React.FC<{ contact: SupportContact }> = ({ contact }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copyLabel = copied
    ? t('common.copied', { defaultValue: 'Copied' })
    : t('sidebar.classes.copyEmail', { defaultValue: 'Copy email' });
  return (
    <li className="flex items-center gap-2 py-2 first:pt-1 last:pb-0">
      <div className="min-w-0 flex-1">
        {contact.name && (
          <p className="font-semibold text-slate-800 [overflow-wrap:anywhere]">
            {contact.name}
          </p>
        )}
        <p className="text-slate-600 [overflow-wrap:anywhere]">
          {contact.email}
        </p>
      </div>
      {/* no-tour-anchor: per-student contact popover, nothing a tour walks to */}
      <button
        type="button"
        aria-label={copyLabel}
        title={copyLabel}
        onClick={() => {
          void copyText(contact.email).then((ok) => {
            if (!ok) return;
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:border-brand-blue-primary hover:text-brand-blue-primary"
      >
        {copied ? (
          <Check size={14} aria-hidden="true" />
        ) : (
          <Copy size={14} aria-hidden="true" />
        )}
        {copied
          ? t('common.copied', { defaultValue: 'Copied' })
          : t('sidebar.classes.copy', { defaultValue: 'Copy' })}
      </button>
    </li>
  );
};

import React, { useEffect, useState } from 'react';
import { Globe, X } from 'lucide-react';
import { SchoolProfileCard } from '@/components/common/SchoolProfileCard';
import { StudentBrandBackdrop } from '@/components/student/StudentBrandBackdrop';
import { browserName, type SchoolProfileState } from '@/utils/schoolProfile';

interface SchoolProfileNoteProps {
  state: Exclude<SchoolProfileState, 'ok'>;
  /** Assignments on the page that need a school Chrome profile. */
  count: number;
  onRecheck: () => void;
}

/** Tells a student which assignments won't open in this browser, with the steps to open them. */
export const SchoolProfileNote: React.FC<SchoolProfileNoteProps> = ({
  state,
  count,
  onRecheck,
}) => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const browser =
    state === 'other-browser' ? browserName(navigator.userAgent) : null;
  return (
    <>
      <div
        role="status"
        className="mb-4 flex items-center gap-3 rounded-2xl border border-brand-blue-primary/20 bg-white px-4 py-3"
      >
        <span
          aria-hidden="true"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-blue-lighter text-brand-blue-primary"
        >
          <Globe className="h-5 w-5" strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-800">
            {count === 1
              ? '1 assignment needs your school Chrome profile'
              : `${count} assignments need your school Chrome profile`}
          </span>
          <span className="mt-0.5 block text-xs text-slate-500">
            {browser
              ? `You're in ${browser}.`
              : "This isn't your school Chrome profile."}
          </span>
        </span>
        {/* no-tour-anchor: student page; live tours run in the teacher app */}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="shrink-0 rounded-lg bg-brand-blue-primary px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-blue-dark focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary focus-visible:ring-offset-2"
        >
          Show steps
        </button>
      </div>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="school-profile-note-title"
          className="fixed inset-0 z-modal overflow-y-auto bg-slate-50 font-sans"
        >
          <StudentBrandBackdrop fixed={false} />
          <div className="relative flex min-h-full items-center justify-center px-4 py-8">
            <SchoolProfileCard
              state={state}
              titleId="school-profile-note-title"
              many={count > 1}
              onRecheck={onRecheck}
            >
              {/* no-tour-anchor: student page; live tours run in the teacher app */}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </SchoolProfileCard>
          </div>
        </div>
      )}
    </>
  );
};

// The sidebar Library page (docs/plans/LIBRARY_PAGE.md); every item opened here opens as a page.
import React, { useState } from 'react';
import {
  ArrowLeft,
  ClipboardCheck,
  ClipboardList,
  Library,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { UseRubricsResult } from '@/hooks/useRubrics';
import { RubricsSection } from './RubricsSection';
import { AssignedSection } from './AssignedSection';
import type { UnifiedAssignmentRow } from '@/components/assignmentsHub/useUnifiedAssignments';

type LibrarySection = 'rubrics' | 'assigned';

const SECTIONS: { id: LibrarySection; label: string; icon: typeof Library }[] =
  [
    { id: 'rubrics', label: 'Rubrics', icon: ClipboardCheck },
    { id: 'assigned', label: 'Assigned', icon: ClipboardList },
  ];

/** `/library?section=assigned` opens that section. */
const sectionFromUrl = (): LibrarySection => {
  const asked = new URLSearchParams(window.location.search).get('section');
  return SECTIONS.find((s) => s.id === asked)?.id ?? SECTIONS[0].id;
};

export const LibraryPage: React.FC<{
  onClose: () => void;
  /** Fixture rubrics for the dev page. */
  rubricsSource?: UseRubricsResult;
  /** Fixture assignment pages for the dev page. */
  assignmentPageFixture?: (row: UnifiedAssignmentRow) => React.ReactNode;
}> = ({ onClose, rubricsSource, assignmentPageFixture }) => {
  const [section, setSection] = useState<LibrarySection>(sectionFromUrl);
  return (
    <div
      className="fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="library-page-title"
    >
      <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16">
        <button
          type="button"
          onClick={onClose}
          {...tourAttr('library-page.close')}
          className="relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20"
          aria-label="Back to board"
          title="Back to board"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <Library
          className="hidden h-5 w-5 text-white/70 md:block"
          aria-hidden
        />
        <h1 id="library-page-title" className="text-base font-bold md:text-lg">
          Library
        </h1>
      </header>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav
          aria-label="Library sections"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 py-2 md:w-56 md:flex-col md:gap-0.5 md:overflow-y-auto md:border-b-0 md:border-r md:pb-6 md:pt-3"
        >
          {SECTIONS.map(({ id, label, icon: Icon }) => {
            const selected = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                aria-current={selected ? 'page' : undefined}
                {...tourFieldAttr('library-page.nav', 'library-page', id)}
                className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-semibold ${
                  selected
                    ? 'bg-brand-blue-primary text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                {label}
              </button>
            );
          })}
        </nav>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {section === 'rubrics' && <RubricsSection source={rubricsSource} />}
          {section === 'assigned' && (
            <AssignedSection pageFixture={assignmentPageFixture} />
          )}
        </main>
      </div>
    </div>
  );
};

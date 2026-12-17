import React, { useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { headerBar } from '@/components/common/lightChrome';
import { EditorTabs, type EditorTab } from '@/components/common/EditorTabs';
import { useLearningRole } from './useLearningRole';
import { ManageModules } from './manage/ManageModules';

type LearningTab = 'required' | 'catalog' | 'completed' | 'manage';
type EmptyTab = Exclude<LearningTab, 'manage'>;

const TABS: readonly EditorTab<LearningTab>[] = [
  {
    key: 'required',
    label: 'Required',
    anchor: tourAttr('learning.tab-required'),
  },
  {
    key: 'catalog',
    label: 'Catalog',
    anchor: tourAttr('learning.tab-catalog'),
  },
  {
    key: 'completed',
    label: 'Completed',
    anchor: tourAttr('learning.tab-completed'),
  },
];

const MANAGE_TAB: EditorTab<LearningTab> = {
  key: 'manage',
  label: 'Manage',
  anchor: tourAttr('learning.tab-manage'),
};

const EMPTY: Record<EmptyTab, { title: string; line: string }> = {
  required: {
    title: 'Nothing required right now',
    line: 'Required learning appears here once it is assigned to you.',
  },
  catalog: {
    title: 'No modules yet',
    line: 'Modules appear here once they are published.',
  },
  completed: {
    title: 'Nothing completed yet',
    line: 'Finished modules and their certificates appear here.',
  },
};

/** Professional Learning (docs/plans/PROFESSIONAL_LEARNING.md L5, L6): a staff member's required work, the catalog and their record. */
export const ProfessionalLearningPage: React.FC = () => {
  const [tab, setTab] = useState<LearningTab>('required');
  const { role } = useLearningRole();
  const tabs = role ? [...TABS, MANAGE_TAB] : TABS;
  const shown: LearningTab = tab === 'manage' && !role ? 'required' : tab;
  const empty = shown === 'manage' ? null : EMPTY[shown];
  return (
    <main className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
      <header className={headerBar}>
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4 sm:px-6">
          <h1 className="text-lg font-bold">Professional Learning</h1>
        </div>
      </header>
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 pt-6 sm:px-6">
        <EditorTabs
          tabs={tabs}
          value={shown}
          onChange={setTab}
          variant="underline"
          ariaLabel="Professional Learning"
        />
        {!empty ? (
          <section role="tabpanel" aria-label={MANAGE_TAB.label}>
            {role && <ManageModules role={role} />}
          </section>
        ) : (
          <section
            role="tabpanel"
            aria-label={tabs.find((t) => t.key === shown)?.label}
            className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center"
          >
            <p className="text-base font-semibold text-slate-900">
              {empty.title}
            </p>
            <p className="text-sm text-slate-600">{empty.line}</p>
          </section>
        )}
      </div>
    </main>
  );
};

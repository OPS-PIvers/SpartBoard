import React, { useEffect, useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { headerBar } from '@/components/common/lightChrome';
import { EditorTabs, type EditorTab } from '@/components/common/EditorTabs';
import { useLearningRole } from './useLearningRole';
import { ManageModules } from './manage/ManageModules';
import { useLearnerData, type LearnerData } from './useLearnerData';
import { RequiredList } from './learn/RequiredList';
import { CatalogList } from './learn/CatalogList';
import { CompletedList } from './learn/CompletedList';
import { ModuleView } from './learn/ModuleView';
import { Spinner } from '@/components/common/Spinner';

type LearningTab = 'required' | 'catalog' | 'completed' | 'manage';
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

/** Professional Learning (docs/plans/PROFESSIONAL_LEARNING.md L5, L6): a staff member's required work, the catalog and their record. */
const moduleParam = () =>
  new URLSearchParams(window.location.search).get('module');

/** The earliest due date among the signed-in person's assignments for one module. */
const dueFor = (data: LearnerData, moduleId: string): number | null => {
  const dates = (data.mine ?? [])
    .filter((a) => a.moduleId === moduleId && a.dueAt !== null)
    .map((a) => a.dueAt ?? 0);
  return dates.length > 0 ? Math.min(...dates) : null;
};

/** The learner tabs and the open module; mounted only while one of them shows. */
const LearnerArea: React.FC<{
  tab: Exclude<LearningTab, 'manage'>;
  openId: string | null;
  onOpen: (id: string | null) => void;
}> = ({ tab, openId, onOpen }) => {
  const data = useLearnerData();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // Lets a due date that passes while the page is open read Overdue.
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  if (data.error && !data.modules) {
    return (
      <p role="alert" className="text-sm font-medium text-brand-red-primary">
        Professional Learning couldn&apos;t load. Refresh the page to try again.
      </p>
    );
  }
  if (!data.modules || !data.progress || !data.mine) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }
  const open = openId ? data.modules.get(openId) : undefined;
  if (open) {
    return (
      <ModuleView
        module={open}
        progress={data.progress.get(open.id)}
        dueAt={dueFor(data, open.id)}
        now={now}
        onClose={() => onOpen(null)}
      />
    );
  }
  return tab === 'required' ? (
    <RequiredList data={data} now={now} onOpen={onOpen} />
  ) : tab === 'catalog' ? (
    <CatalogList data={data} now={now} onOpen={onOpen} />
  ) : (
    <CompletedList data={data} onOpen={onOpen} />
  );
};

/** Professional Learning (docs/plans/PROFESSIONAL_LEARNING.md L5, L6): a staff member's required work, the catalog and their record. */
export const ProfessionalLearningPage: React.FC = () => {
  const [tab, setTab] = useState<LearningTab>('required');
  const [openId, setOpenId] = useState<string | null>(moduleParam);
  const { role } = useLearningRole();
  const tabs = role ? [...TABS, MANAGE_TAB] : TABS;
  const shown: LearningTab = tab === 'manage' && !role ? 'required' : tab;

  useEffect(() => {
    const onPop = () => setOpenId(moduleParam());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openModule = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('module', id);
    else url.searchParams.delete('module');
    window.history.pushState(null, '', url);
    setOpenId(id);
  };

  const changeTab = (next: LearningTab) => {
    if (openId) openModule(null);
    setTab(next);
  };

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
          onChange={changeTab}
          variant="underline"
          ariaLabel="Professional Learning"
        />
        <section
          role="tabpanel"
          aria-label={tabs.find((t) => t.key === shown)?.label}
        >
          {shown === 'manage' ? (
            role && <ManageModules role={role} />
          ) : (
            <LearnerArea tab={shown} openId={openId} onOpen={openModule} />
          )}
        </section>
      </div>
    </main>
  );
};

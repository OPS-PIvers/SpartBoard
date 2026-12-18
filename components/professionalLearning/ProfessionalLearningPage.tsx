import React, { useEffect, useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { headerBar } from '@/components/common/lightChrome';
import { EditorTabs, type EditorTab } from '@/components/common/EditorTabs';
import { useLearningRole } from './useLearningRole';
import { DistrictReport } from './manage/DistrictReport';
import { ManageModules } from './manage/ManageModules';
import { useLearnerData, type LearnerData } from './useLearnerData';
import { RequiredList } from './learn/RequiredList';
import { CatalogList } from './learn/CatalogList';
import { CompletedList } from './learn/CompletedList';
import { ModuleView } from './learn/ModuleView';
import { PathView } from './learn/PathView';
import { Spinner } from '@/components/common/Spinner';
import { learnerCycle } from '@/config/professionalLearningDelivery';

type LearningTab = 'required' | 'catalog' | 'completed' | 'manage' | 'reports';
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

const REPORTS_TAB: EditorTab<LearningTab> = {
  key: 'reports',
  label: 'Reports',
  anchor: tourAttr('learning.tab-reports'),
};

/** Professional Learning (docs/plans/PROFESSIONAL_LEARNING.md L5, L6): a staff member's required work, the catalog and their record. */
const param = (name: 'module' | 'path') =>
  new URLSearchParams(window.location.search).get(name);

/** What the page has open: a module, a path, or a module opened from a path. */
interface Opened {
  moduleId: string | null;
  pathId: string | null;
}

const openedFromUrl = (): Opened => ({
  moduleId: param('module'),
  pathId: param('path'),
});

/** The earliest due date among the signed-in person's assignments for one module or path. */
const dueFor = (data: LearnerData, moduleId: string): number | null => {
  const dates = (data.mine ?? [])
    .filter((a) => a.moduleId === moduleId && a.dueAt !== null)
    .map((a) => a.dueAt ?? 0);
  return dates.length > 0 ? Math.min(...dates) : null;
};

/** The learner tabs and the open module; mounted only while one of them shows. */
const LearnerArea: React.FC<{
  tab: Exclude<LearningTab, 'manage' | 'reports'>;
  opened: Opened;
  onOpen: (next: Opened) => void;
}> = ({ tab, opened, onOpen }) => {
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
  if (
    !data.modules ||
    !data.paths ||
    !data.progress ||
    !data.mine ||
    !data.facts
  ) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }
  const path = opened.pathId ? data.paths.get(opened.pathId) : undefined;
  const open = opened.moduleId ? data.modules.get(opened.moduleId) : undefined;
  const openModule = (moduleId: string) => onOpen({ moduleId, pathId: null });
  const openPath = (pathId: string) => onOpen({ moduleId: null, pathId });
  if (open) {
    const cycle = learnerCycle(
      data.mine,
      open.id,
      data.progress.get(open.id),
      now
    );
    return (
      <ModuleView
        module={open}
        progress={cycle.progress}
        dueAt={cycle.dueAt}
        now={now}
        onClose={() => onOpen({ moduleId: null, pathId: path?.id ?? null })}
      />
    );
  }
  if (path) {
    return (
      <PathView
        path={path}
        modules={data.modules}
        progress={data.progress}
        facts={data.facts}
        dueAt={dueFor(data, path.id)}
        now={now}
        onClose={() => onOpen({ moduleId: null, pathId: null })}
        onOpenModule={(moduleId) => onOpen({ moduleId, pathId: path.id })}
      />
    );
  }
  return tab === 'required' ? (
    <RequiredList
      data={data}
      now={now}
      onOpen={openModule}
      onOpenPath={openPath}
    />
  ) : tab === 'catalog' ? (
    <CatalogList
      data={data}
      now={now}
      onOpen={openModule}
      onOpenPath={openPath}
    />
  ) : (
    <CompletedList data={data} onOpen={openModule} onOpenPath={openPath} />
  );
};

/** Professional Learning (docs/plans/PROFESSIONAL_LEARNING.md L5, L6): a staff member's required work, the catalog and their record. */
export const ProfessionalLearningPage: React.FC = () => {
  const [tab, setTab] = useState<LearningTab>('required');
  const [opened, setOpened] = useState<Opened>(openedFromUrl);
  const { role, buildingAdmin } = useLearningRole();
  const tabs = [
    ...TABS,
    ...(role ? [MANAGE_TAB] : []),
    ...(role === 'manager' || buildingAdmin ? [REPORTS_TAB] : []),
  ];
  const shown: LearningTab = tabs.some((t) => t.key === tab) ? tab : 'required';

  useEffect(() => {
    const onPop = () => setOpened(openedFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const open = (next: Opened) => {
    const url = new URL(window.location.href);
    for (const [name, id] of [
      ['module', next.moduleId],
      ['path', next.pathId],
    ] as const) {
      if (id) url.searchParams.set(name, id);
      else url.searchParams.delete(name);
    }
    window.history.pushState(null, '', url);
    setOpened(next);
  };

  const changeTab = (next: LearningTab) => {
    if (opened.moduleId || opened.pathId) {
      open({ moduleId: null, pathId: null });
    }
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
          {shown === 'reports' ? (
            <DistrictReport
              scope={role === 'manager' ? 'district' : 'building'}
            />
          ) : shown === 'manage' ? (
            role && <ManageModules role={role} />
          ) : (
            <LearnerArea tab={shown} opened={opened} onOpen={open} />
          )}
        </section>
      </div>
    </main>
  );
};

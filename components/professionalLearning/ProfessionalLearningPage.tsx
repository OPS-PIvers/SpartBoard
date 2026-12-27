import React, { useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  GraduationCap,
  ListChecks,
  PencilRuler,
  Route,
} from 'lucide-react';
import { tourAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import { PageHeader } from '@/components/common/PageHeader';
import { PageNavButton, PageNavRail } from '@/components/common/PageNavRail';
import { useLearningRole } from './useLearningRole';
import { DistrictReport } from './manage/DistrictReport';
import { ManageModules, type ManageView } from './manage/ManageModules';
import { useLearnerData, type LearnerData } from './useLearnerData';
import { RequiredList } from './learn/RequiredList';
import { CatalogList } from './learn/CatalogList';
import { CompletedList } from './learn/CompletedList';
import { ModuleView } from './learn/ModuleView';
import { PathView } from './learn/PathView';
import { PageFrame, PageTitleRow } from '@/components/common/PageFrame';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { Spinner } from '@/components/common/Spinner';
import { usePageFrame } from '@/hooks/usePageFrame';
import {
  learnerCycle,
  repeatCycleOpen,
} from '@/config/professionalLearningDelivery';
import { RETURN_PART_PARAM } from '@/config/professionalLearning';
import { moduleReachesLearner } from '@/config/professionalLearningPaths';

type LearningTab =
  'required' | 'catalog' | 'completed' | 'manage' | 'paths' | 'reports';

interface LearningSection {
  key: LearningTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  anchor: TourAnchorAttrs;
}

const TABS: readonly LearningSection[] = [
  {
    key: 'required',
    label: 'Required',
    icon: ListChecks,
    anchor: tourAttr('learning.tab-required'),
  },
  {
    key: 'catalog',
    label: 'Catalog',
    icon: BookOpen,
    anchor: tourAttr('learning.tab-catalog'),
  },
  {
    key: 'completed',
    label: 'Completed',
    icon: Award,
    anchor: tourAttr('learning.tab-completed'),
  },
];

const MANAGE_TAB: LearningSection = {
  key: 'manage',
  label: 'Modules',
  icon: PencilRuler,
  anchor: tourAttr('learning.tab-manage'),
};

const PATHS_TAB: LearningSection = {
  key: 'paths',
  label: 'Paths',
  icon: Route,
  anchor: tourAttr('learning.tab-paths'),
};

const REPORTS_TAB: LearningSection = {
  key: 'reports',
  label: 'Reports',
  icon: BarChart3,
  anchor: tourAttr('learning.tab-reports'),
};

const param = (name: 'module' | 'path') =>
  new URLSearchParams(window.location.search).get(name);

interface Opened {
  moduleId: string | null;
  pathId: string | null;
}

const openedFromUrl = (): Opened => ({
  moduleId: param('module'),
  pathId: param('path'),
});

const dueFor = (data: LearnerData, moduleId: string): number | null => {
  const dates = (data.mine ?? [])
    .filter((a) => a.moduleId === moduleId && a.dueAt !== null)
    .map((a) => a.dueAt ?? 0);
  return dates.length > 0 ? Math.min(...dates) : null;
};

const LearnerArea: React.FC<{
  tab: Exclude<LearningTab, 'manage' | 'paths' | 'reports'>;
  opened: Opened;
  onOpen: (next: Opened) => void;
}> = ({ tab, opened, onOpen }) => {
  const framed = usePageFrame();
  const heading = framed && (
    <PageTitleRow title={TABS.find((t) => t.key === tab)?.label ?? ''} />
  );
  const data = useLearnerData();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  if (
    data.error &&
    (!data.modules ||
      !data.paths ||
      !data.progress ||
      !data.mine ||
      !data.facts)
  ) {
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
    return framed ? (
      <>
        {!opened.moduleId && !opened.pathId && heading}
        <PageSkeleton
          layout="list"
          padded={false}
          toolbar={false}
          searchBar
          plain
        />
      </>
    ) : (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }
  const path = opened.pathId ? data.paths.get(opened.pathId) : undefined;
  const open = opened.moduleId ? data.modules.get(opened.moduleId) : undefined;
  const openModule = (moduleId: string) => onOpen({ moduleId, pathId: null });
  const openPath = (pathId: string) => onOpen({ moduleId: null, pathId });
  if (open && !moduleReachesLearner(open, data.mine, data.paths.values())) {
    return (
      <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
        <p className="text-base font-semibold text-slate-900">
          This module isn&apos;t assigned to you
        </p>
        <p className="text-sm text-slate-600">
          Ask the person who shared it to assign it to you.
        </p>
      </div>
    );
  }
  if (open) {
    const stored = data.progress.get(open.id);
    const cycle = learnerCycle(data.mine, open.id, stored, now);
    return (
      <ModuleView
        module={open}
        progress={cycle.progress}
        repeatCycle={repeatCycleOpen(stored, cycle.progress)}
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
        onOpenModule={(moduleId) => onOpen({ moduleId, pathId: path.id })}
      />
    );
  }
  const missing =
    opened.moduleId || opened.pathId ? (
      <p role="status" className="text-sm font-medium text-slate-700">
        {opened.moduleId
          ? 'This module isn’t available.'
          : 'This path isn’t available.'}
      </p>
    ) : null;
  const list =
    tab === 'required' ? (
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
  return (
    <>
      {heading}
      <div className="flex flex-col gap-4">
        {missing}
        {list}
      </div>
    </>
  );
};

export const ProfessionalLearningPage: React.FC = () => {
  const [tab, setTab] = useState<LearningTab>('required');
  const [opened, setOpened] = useState<Opened>(openedFromUrl);
  const [manageView, setManageView] = useState<ManageView>(null);
  const { role, buildingAdmin } = useLearningRole();
  const framed = usePageFrame();
  const tabs = [
    ...TABS,
    ...(role ? [MANAGE_TAB, PATHS_TAB] : []),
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
    url.searchParams.delete(RETURN_PART_PARAM);
    url.searchParams.delete('code');
    window.history.pushState(null, '', url);
    setOpened(next);
  };

  const changeTab = (next: LearningTab) => {
    if (opened.moduleId || opened.pathId) {
      open({ moduleId: null, pathId: null });
    }
    setManageView(null);
    setTab(next);
  };

  const managing = shown === 'manage' || shown === 'paths';
  const listLabel = tabs.find((t) => t.key === shown)?.label ?? 'list';
  const back =
    managing && manageView
      ? { label: `Back to ${listLabel}`, go: () => setManageView(null) }
      : !managing && shown !== 'reports' && opened.moduleId && opened.pathId
        ? {
            label: 'Back to path',
            go: () => open({ moduleId: null, pathId: opened.pathId }),
          }
        : !managing && shown !== 'reports' && (opened.moduleId || opened.pathId)
          ? {
              label: `Back to ${listLabel}`,
              go: () => open({ moduleId: null, pathId: null }),
            }
          : {
              label: 'Back to board',
              go: () => window.location.assign('/'),
            };

  const rail = (
    <PageNavRail label="Professional Learning sections">
      {tabs.map((t) => (
        <PageNavButton
          key={t.key}
          label={t.label}
          icon={t.icon}
          selected={shown === t.key}
          onClick={() => changeTab(t.key)}
          anchor={t.anchor}
        />
      ))}
    </PageNavRail>
  );
  const content =
    shown === 'reports' ? (
      <DistrictReport scope={role === 'manager' ? 'district' : 'building'} />
    ) : shown === 'manage' || shown === 'paths' ? (
      role && (
        <ManageModules
          key={shown}
          view={manageView}
          setView={setManageView}
          role={role}
          show={shown === 'paths' ? 'path' : 'module'}
        />
      )
    ) : (
      <LearnerArea tab={shown} opened={opened} onOpen={open} />
    );

  if (framed)
    return (
      <PageFrame
        title="Professional Learning"
        icon={GraduationCap}
        onBack={back.go}
        backLabel={back.label}
        backAnchor={tourAttr('learning.back')}
        rail={rail}
        standalone
      >
        {content}
      </PageFrame>
    );

  return (
    <div className="flex h-screen h-dvh flex-col overscroll-none bg-slate-50">
      <PageHeader
        title="Professional Learning"
        icon={GraduationCap}
        onBack={back.go}
        backLabel={back.label}
        anchor={tourAttr('learning.back')}
      />
      <div className="group/pl flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="contents group-has-[[data-module-player=rail]]/pl:hidden">
          {rail}
        </div>
        <main
          aria-label={tabs.find((t) => t.key === shown)?.label}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-24 has-[[data-module-player]]:pb-0"
        >
          <div className="flex w-full flex-col gap-6 px-4 py-4 has-[[data-module-player]]:min-h-full has-[[data-module-player]]:p-0">
            {content}
          </div>
        </main>
      </div>
    </div>
  );
};

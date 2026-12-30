import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart2,
  ClipboardCheck,
  LayoutGrid,
  Link2,
  School,
  TriangleAlert,
  Users,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react';
import { auth, isAuthBypass } from '@/config/firebase';
import { canonicalBuildingId } from '@/config/buildings';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { Select } from '@/components/common/Select';
import { useAuth } from '@/context/useAuth';
import { logError } from '@/utils/logError';
import { usePreviewUsage } from '../access/usePreviewUsage';
import { ActiveStudentsModal } from './ActiveStudentsModal';
import type { StudentKpiCategory } from './activeStudents';
import { AiSection } from './AiSection';
import {
  normalizeAnalyticsResponse,
  type AnalyticsData,
  type EngagementCounts,
  type KpiUser,
  type RawAnalyticsData,
} from './analyticsData';
import { AssignmentsSection } from './AssignmentsSection';
import { BuildingsSection } from './BuildingsSection';
import { useBuildingNames } from './buildingNames';
import { buildInsights, type InsightTarget } from './insights';
import { LinksPanel } from './LinksPanel';
import { OverviewSection, type StaffMetric } from './OverviewSection';
import { PeopleModal } from './PeopleModal';
import { ProblemsSection } from './ProblemsSection';
import { StaffSection } from './StaffSection';
import { useAppSignals } from './useAppSignals';
import { WIDGET_LABELS } from './widgetLabels';
import { WidgetsSection } from './WidgetsSection';
import { WidgetUsersModal } from './WidgetUsersModal';

type AnalyticsErrorState =
  { kind: 'cold-start'; message: string } | { kind: 'fatal'; message: string };

type AnalyticsTab =
  | 'overview'
  | 'staff'
  | 'buildings'
  | 'widgets'
  | 'assignments'
  | 'ai'
  | 'problems'
  | 'links';

const TABS: { id: AnalyticsTab; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'staff', label: 'Staff', icon: Users },
  { id: 'buildings', label: 'Buildings', icon: School },
  { id: 'widgets', label: 'Widgets', icon: BarChart2 },
  { id: 'assignments', label: 'Assignments', icon: ClipboardCheck },
  { id: 'ai', label: 'AI', icon: WandSparkles },
  { id: 'problems', label: 'Problems', icon: TriangleAlert },
  { id: 'links', label: 'Links', icon: Link2 },
];

const FILTERED_TABS: ReadonlySet<AnalyticsTab> = new Set([
  'overview',
  'staff',
  'assignments',
]);

const STAFF_METRICS: Record<
  StaffMetric,
  { title: string; has: (u: KpiUser) => boolean }
> = {
  registered: { title: 'Signed up', has: (u) => u.hasAccount ?? true },
  monthly: { title: 'Active this month', has: (u) => u.isMonthlyActive },
  weekly: { title: 'Active this week', has: (u) => u.isWeeklyActive },
  daily: { title: 'Active today', has: (u) => u.isDailyActive },
};

const ZERO: EngagementCounts = { total: 0, monthly: 0, weekly: 0, daily: 0 };

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const updatedText = (meta: { computedAt: number }) => {
  const sameDay =
    new Date(meta.computedAt).toDateString() === new Date().toDateString();
  const day = sameDay
    ? 'today'
    : new Date(meta.computedAt).toLocaleDateString([], {
        month: 'short',
        day: 'numeric',
      });
  return `Updated ${day} at ${clock(meta.computedAt)}`;
};

export const AnalyticsManager: React.FC = () => {
  const { nameOf } = useBuildingNames();
  const { orgId, roleId } = useAuth();
  const signals = useAppSignals();
  const previewUsage = usePreviewUsage();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<AnalyticsErrorState | null>(null);
  const [tab, setTab] = useState<AnalyticsTab>('overview');
  const [widgetFilter, setWidgetFilter] = useState<'all' | 'falling'>('all');
  const [selectedDomain, setSelectedDomain] = useState('all');
  const [selectedBuilding, setSelectedBuilding] = useState('all');
  const [people, setPeople] = useState<{
    title: string;
    users: KpiUser[];
  } | null>(null);
  const [openWidget, setOpenWidget] = useState<string | null>(null);
  const [studentModal, setStudentModal] = useState<StudentKpiCategory | null>(
    null
  );
  const topRef = useRef<HTMLDivElement>(null);

  const requestSequenceRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSequenceRef.current += 1;
    };
  }, []);

  const fetchAnalytics = useCallback(async () => {
    if (!orgId) {
      requestSequenceRef.current += 1;
      if (isMountedRef.current) {
        setLoading(false);
        setData(null);
        setError({
          kind: 'fatal',
          message:
            'No organization selected. Analytics require an active organization.',
        });
      }
      return;
    }
    const requestId = requestSequenceRef.current + 1;
    requestSequenceRef.current = requestId;

    try {
      setLoading(true);
      setError(null);

      if (import.meta.env.DEV && isAuthBypass) {
        const { sampleAnalytics } =
          await import('@/components/dev/analyticsSample');
        if (isMountedRef.current && requestId === requestSequenceRef.current)
          setData(normalizeAnalyticsResponse(sampleAnalytics()));
        return;
      }

      const user = auth.currentUser;
      if (!user) throw new Error('Not authenticated');

      const token = await user.getIdToken();
      const response = await fetch('/api/admin-analytics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ orgId }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          message?: string;
          error?: string;
        };
        const msg = body.message ?? body.error ?? `HTTP ${response.status}`;
        if (response.status === 503) {
          if (
            isMountedRef.current &&
            requestId === requestSequenceRef.current
          ) {
            setData(null);
            setError({ kind: 'cold-start', message: msg });
          }
          return;
        }
        throw new Error(msg);
      }

      const raw = (await response.json()) as RawAnalyticsData;
      const normalized = normalizeAnalyticsResponse(raw);

      if (!isMountedRef.current || requestId !== requestSequenceRef.current) {
        return;
      }
      setData(normalized);
    } catch (err: unknown) {
      logError('AnalyticsManager.fetch', err, { orgId });
      if (!isMountedRef.current || requestId !== requestSequenceRef.current) {
        return;
      }
      setError({
        kind: 'fatal',
        message:
          err instanceof Error
            ? err.message
            : 'An error occurred loading analytics data',
      });
    } finally {
      if (isMountedRef.current && requestId === requestSequenceRef.current) {
        setLoading(false);
      }
    }
  }, [orgId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount/org change; loading state follows the request
    void fetchAnalytics();
  }, [fetchAnalytics]);

  const counts = useMemo((): EngagementCounts => {
    if (!data) return ZERO;
    const { users } = data;
    if (selectedDomain === 'all')
      return selectedBuilding === 'all'
        ? users
        : (users.buildings[selectedBuilding] ?? ZERO);
    return selectedBuilding === 'all'
      ? (users.domains[selectedDomain] ?? ZERO)
      : (users.domainBuilding[selectedDomain]?.[selectedBuilding] ?? ZERO);
  }, [data, selectedBuilding, selectedDomain]);

  const filtered = selectedDomain !== 'all' || selectedBuilding !== 'all';
  const filteredUserList = useMemo(() => {
    const list = data?.users.userList ?? [];
    if (selectedDomain === 'all' && selectedBuilding === 'all') return list;
    return list.filter((u) => {
      if (selectedDomain !== 'all') {
        const domain = u.email.includes('@')
          ? u.email.split('@')[1]
          : 'unknown';
        if (domain !== selectedDomain) return false;
      }
      if (selectedBuilding !== 'all') {
        if (selectedBuilding === 'none') {
          if (u.buildings.length > 0) return false;
        } else {
          if (
            !u.buildings.some(
              (b) => canonicalBuildingId(b) === selectedBuilding
            )
          )
            return false;
        }
      }
      return true;
    });
  }, [data, selectedDomain, selectedBuilding]);

  const domains = useMemo(
    () => (data ? Object.keys(data.users.domains).filter(Boolean).sort() : []),
    [data]
  );
  const buildingOptions = useMemo(
    () =>
      Object.keys(data?.users.buildings ?? {})
        .filter((id) => id !== 'none')
        .sort((a, b) => nameOf(a).localeCompare(nameOf(b))),
    [data, nameOf]
  );
  const buildingsByEmail = useMemo(
    () =>
      new Map(
        (data?.users.userList ?? []).map((u) => [
          u.email.toLowerCase(),
          u.buildings,
        ])
      ),
    [data]
  );
  const insights = useMemo(
    () =>
      data
        ? buildInsights({
            data,
            users: filteredUserList,
            errors: signals.status === 'ready' ? signals.summary.errors : [],
            searches:
              signals.status === 'ready' ? signals.summary.searches : [],
          })
        : [],
    [data, filteredUserList, signals]
  );

  const goTo = (next: AnalyticsTab) => {
    setTab(next);
    topRef.current?.scrollIntoView({ block: 'start' });
  };
  const openInsight = (target: InsightTarget) => {
    if (target.kind === 'people') {
      setPeople({ title: target.title, users: target.users });
      return;
    }
    setWidgetFilter(target.section === 'widgets' ? 'falling' : 'all');
    goTo(target.section);
  };

  const nav = (
    <>
      <div className="hidden lg:block">
        <SegmentedControl
          fullWidth
          ariaLabel="Analytics sections"
          value={tab}
          onChange={(next) => {
            setWidgetFilter('all');
            setTab(next);
          }}
          tabId={(id) => `analytics-tab-${id}`}
          panelId={(id) => `analytics-panel-${id}`}
          options={TABS.map((t) => ({
            value: t.id,
            label: t.label,
            icon: t.icon,
            anchor: tourFieldAttr('admin.analytics.tab', 'admin', t.id),
          }))}
        />
      </div>
      <Select
        anchor={tourAttr('admin.analytics.section-select')}
        aria-label="Analytics section"
        size="lg"
        className="lg:hidden"
        value={tab}
        onChange={(next) => {
          setWidgetFilter('all');
          setTab(next);
        }}
        options={TABS.map((t) => ({ value: t.id, label: t.label }))}
      />
    </>
  );

  const showFilters = data !== null && FILTERED_TABS.has(tab);
  const filters = showFilters && (
    <div className="flex flex-wrap gap-2">
      <Select
        anchor={tourAttr('admin.analytics.building-filter')}
        aria-label="Filter by building"
        value={selectedBuilding}
        onChange={setSelectedBuilding}
        className="w-auto"
      >
        <option value="all">All buildings</option>
        {buildingOptions.map((id) => (
          <option key={id} value={id}>
            {nameOf(id)}
          </option>
        ))}
        {data.users.buildings.none && <option value="none">No building</option>}
      </Select>
      {domains.length > 1 && tab !== 'assignments' && (
        <Select
          anchor={tourAttr('admin.analytics.domain-filter')}
          aria-label="Filter by email domain"
          value={selectedDomain}
          onChange={setSelectedDomain}
          className="w-auto"
        >
          <option value="all">All email domains</option>
          {domains.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </Select>
      )}
    </div>
  );

  const section = (): React.ReactNode => {
    if (tab === 'links') return <LinksPanel />;
    if (tab === 'problems') return <ProblemsSection signals={signals} />;
    if (loading)
      return (
        <PageSkeleton
          layout="cards"
          toolbar={false}
          padded={false}
          plain
          rows={4}
          label="Loading analytics"
        />
      );
    if (error)
      return (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5"
        >
          <AlertCircle
            aria-hidden
            className={`mt-0.5 h-5 w-5 shrink-0 ${error.kind === 'fatal' ? 'text-red-700' : 'text-slate-400'}`}
          />
          <div>
            <h3 className="font-bold text-slate-900">
              {error.kind === 'fatal'
                ? 'Analytics did not load'
                : 'Analytics are not ready yet'}
            </h3>
            <p className="text-sm text-slate-600">{error.message}</p>
          </div>
        </div>
      );
    if (!data) return null;
    switch (tab) {
      case 'overview':
        return (
          <OverviewSection
            data={data}
            counts={counts}
            registered={
              filtered && (data.users.userList?.length ?? 0) > 0
                ? filteredUserList.filter((u) => u.hasAccount ?? true).length
                : data.users.registered
            }
            insights={insights}
            onInsight={openInsight}
            onStaffMetric={
              filteredUserList.length > 0
                ? (metric) =>
                    setPeople({
                      title: STAFF_METRICS[metric].title,
                      users: filteredUserList.filter(STAFF_METRICS[metric].has),
                    })
                : undefined
            }
            onStudentMetric={
              data.students && roleId !== 'building_admin'
                ? setStudentModal
                : undefined
            }
          />
        );
      case 'staff':
        return (
          <StaffSection
            data={data}
            users={filteredUserList}
            onPeople={(title, users) => setPeople({ title, users })}
          />
        );
      case 'buildings':
        return <BuildingsSection data={data} onWidget={setOpenWidget} />;
      case 'widgets':
        return (
          <WidgetsSection
            data={data}
            previewUsage={previewUsage}
            initialFilter={widgetFilter}
            onOpen={setOpenWidget}
          />
        );
      case 'assignments':
        return <AssignmentsSection data={data} building={selectedBuilding} />;
      case 'ai':
        return <AiSection data={data} />;
    }
  };

  const widgetUsage = openWidget
    ? data?.widgets.usage?.[openWidget]
    : undefined;

  return (
    <div ref={topRef} className="scroll-mt-4 space-y-4 pb-12">
      <div className="sticky top-0 z-10">{nav}</div>
      {(showFilters || data?.meta) && tab !== 'links' && tab !== 'problems' && (
        <div className="flex flex-col gap-x-4 gap-y-2 sm:flex-row sm:items-center">
          {filters}
          {data?.meta && (
            <p className="text-sm text-slate-500 sm:ml-auto">
              {updatedText(data.meta)}
            </p>
          )}
        </div>
      )}
      {data?.meta?.partial && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertTriangle
            aria-hidden
            className="h-4 w-4 shrink-0 text-amber-700"
          />
          Some staff data did not load. Counts may be low.
        </p>
      )}
      <div
        key={tab}
        role="tabpanel"
        id={`analytics-panel-${tab}`}
        aria-label={TABS.find((t) => t.id === tab)?.label}
        className="transition-[opacity,translate] duration-200 ease-out-strong starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none"
      >
        {section()}
      </div>

      {people && <PeopleModal {...people} onClose={() => setPeople(null)} />}
      {openWidget && data && (
        <WidgetUsersModal
          row={{
            name: WIDGET_LABELS[openWidget] ?? openWidget,
            total: data.widgets.totalInstances[openWidget] ?? 0,
            users: data.widgets.usersByType?.[openWidget]?.count ?? 0,
            usage: widgetUsage,
          }}
          buildingsByEmail={buildingsByEmail}
          onClose={() => setOpenWidget(null)}
        />
      )}
      {studentModal && orgId && (
        <ActiveStudentsModal
          orgId={orgId}
          category={studentModal}
          onClose={() => setStudentModal(null)}
        />
      )}
    </div>
  );
};

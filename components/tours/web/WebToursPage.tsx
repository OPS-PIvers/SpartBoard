import React, {
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Plus,
  Settings,
  Users,
} from 'lucide-react';
import type { GuidedLearningSet } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { focusRing, headerBar } from '@/components/common/lightChrome';
import {
  createWebTourDraft,
  loadWebTourDraft,
  saveWebTourDraft,
  watchWebTourDrafts,
} from '@/components/tours/webTours';
import { logError } from '@/utils/logError';
import { EDIT_WEB_TOUR_PARAM, EDIT_WEB_TOUR_STEP_PARAM } from './tourLinks';
import { WebTourList, type Notice, type TourSort } from './WebTourList';
import { useWebTourListData, type RowFacts } from './useWebTourListData';
import { useTourAuthor } from './useTourAuthor';
import { AuthContext } from '@/context/AuthContextValue';
import { webTourSite } from './tourLinks';
import { webToursDevSeed } from './webToursDevSeed';
import { useCanFreshservice, useCanFreshserviceSettings } from './freshservice';
import { useFreshserviceArticles } from './freshserviceArticles';
import { SearchField } from '@/components/common/SearchField';
import { Select } from '@/components/common/Select';
import { Button } from '@/components/common/Button';
import { PageFrame } from '@/components/common/PageFrame';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { Spinner } from '@/components/common/Spinner';
import { lazyNamed } from '@/utils/lazyNamed';

const TourAuthorsDialog = lazyNamed(
  () => import('./TourAuthorsDialog'),
  'TourAuthorsDialog'
);
const FreshserviceSettings = lazyNamed(
  () => import('./FreshserviceSettings'),
  'FreshserviceSettings'
);

type Filter = 'all' | 'issues' | 'published' | 'changed' | 'draft' | 'public';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All tours' },
  { value: 'issues', label: 'Needs fixes' },
  { value: 'published', label: 'Published' },
  { value: 'changed', label: 'Changed since publish' },
  { value: 'draft', label: 'Drafts' },
  { value: 'public', label: 'Public link on' },
];

type FreshFilter = '' | 'sent' | 'unsent' | 'stale';
const FRESH_FILTERS: { value: FreshFilter; label: string }[] = [
  { value: '', label: 'FreshService: any' },
  { value: 'sent', label: 'Sent to FreshService' },
  { value: 'unsent', label: 'Not sent' },
  { value: 'stale', label: 'Needs update' },
];

const matchesFresh = (want: FreshFilter, facts: RowFacts | undefined) => {
  if (!want) return true;
  if (!facts) return false;
  if (want === 'sent') return facts.fresh !== 'none';
  if (want === 'unsent') return facts.fresh === 'none';
  return facts.fresh === 'stale';
};

const ME = 'me';
const VIEW_KEY = 'spartboard.webTours.view';

interface ListView {
  filter: Filter;
  site: string;
  author: string;
  fresh: FreshFilter;
  sort: TourSort;
}

const DEFAULT_VIEW: ListView = {
  filter: 'all',
  site: '',
  author: '',
  fresh: '',
  sort: 'newest',
};

function readView(): ListView {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return DEFAULT_VIEW;
    const v = raw as Record<string, unknown>;
    return {
      filter: FILTERS.some((f) => f.value === v.filter)
        ? (v.filter as Filter)
        : 'all',
      site: typeof v.site === 'string' ? v.site : '',
      author: typeof v.author === 'string' ? v.author : '',
      fresh: FRESH_FILTERS.some((f) => f.value === v.fresh)
        ? (v.fresh as FreshFilter)
        : '',
      sort: v.sort === 'name' ? 'name' : 'newest',
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

function writeView(view: ListView): void {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    // A browser that blocks storage just forgets the choices.
  }
}

const matchesFilter = (filter: Filter, facts: RowFacts | undefined) => {
  if (filter === 'all') return true;
  if (!facts) return false;
  if (filter === 'issues') return facts.status === 'issues';
  if (filter === 'public') return facts.publicOn;
  return facts.publish === filter;
};

const WebTourEditor = lazyNamed(
  () => import('./WebTourEditor'),
  'WebTourEditor'
);

const SET_ID = /^[A-Za-z0-9_-]{1,128}$/;

export const WebToursPage: React.FC = () => {
  const [tours, setTours] = useState<GuidedLearningSet[] | null>(
    () => webToursDevSeed()?.tours ?? null
  );
  const [open, setOpen] = useState<{
    set: GuidedLearningSet;
    stepId?: string;
    check?: boolean;
    fix?: boolean;
  } | null>(null);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<ListView>(readView);
  const myUid = useContext(AuthContext)?.user?.uid ?? null;
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const canFresh = useCanFreshserviceSettings();
  const auth = useContext(AuthContext);
  const articles = useFreshserviceArticles(
    useCanFreshservice(),
    auth?.adminDoc ?? null
  );
  const fresh: FreshFilter = articles ? view.fresh : '';
  const entries = useWebTourListData(tours, {
    author: useTourAuthor().author,
    articles,
  });
  const [freshOpen, setFreshOpen] = useState(false);
  const adminEmail = auth?.isAdmin ? (auth.user?.email ?? null) : null;
  const [authorsOpen, setAuthorsOpen] = useState(false);
  const [linkedId] = useState(() =>
    new URL(window.location.href).searchParams.get(EDIT_WEB_TOUR_PARAM)
  );
  const [linkedStepId] = useState(() =>
    new URL(window.location.href).searchParams.get(EDIT_WEB_TOUR_STEP_PARAM)
  );

  const adminDoc = auth?.adminDoc ?? null;
  useEffect(() => {
    if (webToursDevSeed()) return;
    return watchWebTourDrafts(
      adminDoc,
      (sets) => {
        setListFailed(false);
        setTours(sets);
      },
      () => setListFailed(true)
    );
  }, [adminDoc]);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null)
        window.clearTimeout(noticeTimer.current);
    },
    []
  );

  const showNotice = (n: Notice) => {
    setNotice(n);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
  };

  const rename = async (set: GuidedLearningSet, title: string) => {
    if (webToursDevSeed()) {
      setTours((ts) =>
        (ts ?? []).map((t) => (t.id === set.id ? { ...t, title } : t))
      );
      return true;
    }
    try {
      const fresh = await loadWebTourDraft(set.id).catch(() => set);
      if (!fresh) return true;
      await saveWebTourDraft({ ...fresh, title });
      return true;
    } catch (err) {
      logError('WebToursPage.rename', err, { setId: set.id });
      showNotice({ tone: 'error', text: "The name couldn't be saved." });
      return false;
    }
  };

  const changeView = (patch: Partial<ListView>) => {
    const next = { ...view, ...patch };
    writeView(next);
    setView(next);
  };

  const sites = [
    ...new Set((tours ?? []).flatMap((t) => webTourSite(t) ?? [])),
  ].sort();
  const authors = [
    ...new Map(
      (tours ?? []).flatMap((t) =>
        t.authorUid ? [[t.authorUid, t.authorName ?? 'Unknown'] as const] : []
      )
    ),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const site = sites.includes(view.site) ? view.site : '';
  const author =
    view.author === ME || authors.some(([uid]) => uid === view.author)
      ? view.author
      : '';
  const { filter, sort } = view;

  const q = query.trim().toLowerCase();
  const hiddenIds = new Set(
    (tours ?? [])
      .filter(
        (t) =>
          (q &&
            !`${t.title.trim() || 'Untitled web tour'} ${webTourSite(t) ?? ''} ${t.authorName ?? ''}`
              .toLowerCase()
              .includes(q)) ||
          (site && webTourSite(t) !== site) ||
          (author && t.authorUid !== (author === ME ? myUid : author)) ||
          !matchesFilter(filter, entries.get(t.id)?.facts) ||
          !matchesFresh(fresh, entries.get(t.id)?.facts)
      )
      .map((t) => t.id)
  );
  const shown = (tours?.length ?? 0) - hiddenIds.size;
  const needFixes = [...entries.values()].filter(
    (e) => e.facts.status === 'issues'
  ).length;

  useEffect(() => {
    if (!linkedId) return;
    const url = new URL(window.location.href);
    url.searchParams.delete(EDIT_WEB_TOUR_PARAM);
    url.searchParams.delete(EDIT_WEB_TOUR_STEP_PARAM);
    window.history.replaceState(window.history.state, '', url.toString());
    if (!SET_ID.test(linkedId)) return;
    let cancelled = false;
    loadWebTourDraft(linkedId).then(
      (set) => {
        if (cancelled) return;
        if (set) setOpen({ set, stepId: linkedStepId ?? undefined });
        else setMessage("That web tour wasn't found.");
      },
      (err: unknown) => {
        logError('open web tour from link', err, { setId: linkedId });
        if (!cancelled) setMessage("That web tour couldn't be opened.");
      }
    );
    return () => {
      cancelled = true;
    };
  }, [linkedId, linkedStepId]);

  const create = async () => {
    setCreating(true);
    setMessage(null);
    try {
      setOpen({ set: await createWebTourDraft() });
    } catch (err) {
      logError('WebToursPage.create', err);
      setMessage('The web tour could not be created.');
    } finally {
      setCreating(false);
    }
  };

  const edit = (set: GuidedLearningSet, stepId?: string, fix?: boolean) => {
    setMessage(null);
    setOpen({ set, stepId, fix });
  };

  const check = (set: GuidedLearningSet) => {
    setMessage(null);
    setOpen({ set, check: true });
  };

  const headerTools = (
    <>
      {adminEmail && (
        <button
          type="button"
          onClick={() => setAuthorsOpen(true)}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-white ring-1 ring-inset ring-white/40 hover:bg-white/10 ${focusRing}`}
          {...tourAttr('web-tours.authors')}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Authors</span>
        </button>
      )}
      {canFresh && (
        <button
          type="button"
          onClick={() => setFreshOpen(true)}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-white ring-1 ring-inset ring-white/40 hover:bg-white/10 ${focusRing}`}
          {...tourAttr('web-tours.freshservice-settings')}
        >
          <Settings className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">FreshService</span>
        </button>
      )}
    </>
  );
  const searchField = (
    <SearchField
      value={query}
      onChange={setQuery}
      placeholder="Search by name, website or author"
      ariaLabel="Search web tours"
      anchor={tourAttr('web-tours.search')}
      className="min-w-0 flex-1 sm:min-w-64"
    />
  );
  const siteSelect = (
    <label className="sm:w-48">
      <span className="sr-only">Website</span>
      <Select
        value={site}
        onChange={(value) => changeView({ site: value })}
        anchor={tourAttr('web-tours.filter-site')}
      >
        <option value="">All websites</option>
        {sites.map((host) => (
          <option key={host} value={host}>
            {host}
          </option>
        ))}
      </Select>
    </label>
  );
  const authorSelect = (
    <label className="sm:w-44">
      <span className="sr-only">Author</span>
      <Select
        value={author}
        onChange={(value) => changeView({ author: value })}
        anchor={tourAttr('web-tours.filter-author')}
      >
        <option value="">Anyone</option>
        <option value={ME}>Me</option>
        {authors.map(([uid, name]) => (
          <option key={uid} value={uid}>
            {name}
          </option>
        ))}
      </Select>
    </label>
  );
  const statusSelect = (
    <label className="sm:w-48">
      <span className="sr-only">Show</span>
      <Select
        value={filter}
        onChange={(value) => changeView({ filter: value })}
        anchor={tourAttr('web-tours.filter')}
      >
        {FILTERS.map((f) => (
          <option key={f.value} value={f.value}>
            {f.value === 'issues' && needFixes > 0
              ? `${f.label} (${needFixes})`
              : f.label}
          </option>
        ))}
      </Select>
    </label>
  );
  const freshSelect = articles && (
    <label className="sm:w-48">
      <span className="sr-only">FreshService</span>
      <Select
        value={fresh}
        onChange={(value) => changeView({ fresh: value })}
        anchor={tourAttr('web-tours.filter-fresh')}
      >
        {FRESH_FILTERS.map((f) => (
          <option key={f.value} value={f.value}>
            {f.label}
          </option>
        ))}
      </Select>
    </label>
  );
  const sortSelect = (
    <label className="sm:w-40">
      <span className="sr-only">Sort</span>
      <Select
        value={sort}
        onChange={(value) => changeView({ sort: value })}
        anchor={tourAttr('web-tours.sort')}
      >
        <option value="newest">Newest first</option>
        <option value="name">Name</option>
      </Select>
    </label>
  );
  const messageAlert = message && (
    <p
      role="alert"
      className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
    >
      {message}
    </p>
  );
  const loadError = (
    <p
      role="alert"
      className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
    >
      Web tours couldn&apos;t load.
    </p>
  );
  const tourList = tours && (
    <>
      <WebTourList
        tours={tours}
        hiddenIds={hiddenIds}
        sort={sort}
        onEdit={edit}
        onCheck={check}
        onRename={rename}
        onNotice={showNotice}
        entries={entries}
        articles={articles ?? undefined}
      />
      {tours.length > 0 && shown === 0 && (
        <p className={`py-6 text-center text-sm text-slate-600`}>
          No tours match.
        </p>
      )}
    </>
  );
  const overlays = (
    <>
      {authorsOpen && adminEmail && (
        <Suspense fallback={null}>
          <TourAuthorsDialog
            adminEmail={adminEmail}
            onClose={() => setAuthorsOpen(false)}
          />
        </Suspense>
      )}
      {freshOpen && (
        <Suspense fallback={null}>
          <FreshserviceSettings
            onClose={() => setFreshOpen(false)}
            onSaved={() => {
              setFreshOpen(false);
              showNotice({ tone: 'success', text: 'FreshService saved.' });
            }}
          />
        </Suspense>
      )}
      {open && (
        <Suspense fallback={null}>
          <WebTourEditor
            initial={open.set}
            initialStepId={open.stepId}
            startCheck={open.check}
            startFix={open.fix}
            onClose={() => setOpen(null)}
          />
        </Suspense>
      )}
      {notice && (
        <div
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
            notice.tone === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-white text-slate-900'
          }`}
        >
          {notice.tone === 'error' ? (
            <AlertCircle
              className="h-5 w-5 shrink-0 text-red-600"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="h-5 w-5 shrink-0 text-emerald-600"
              aria-hidden="true"
            />
          )}
          {notice.text}
        </div>
      )}
    </>
  );
  const hasToolbar = !listFailed && (tours === null || tours.length > 0);

  if (auth?.canAccessFeature('page-frame')) {
    return (
      <PageFrame
        title="Web tours"
        icon={Globe}
        onBack={() => window.location.assign('/')}
        backAnchor={tourAttr('web-tours.back')}
        backLabel="Back to board"
        headerActions={
          <div className="flex items-center gap-2">{headerTools}</div>
        }
        standalone
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-end gap-2">
            {hasToolbar && searchField}
            <Button
              onClick={() => void create()}
              isLoading={creating}
              textCase="sentence"
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              className="min-h-10 shrink-0"
              {...tourAttr('web-tours.new')}
            >
              New web tour
            </Button>
          </div>
          {hasToolbar && (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {siteSelect}
              {authorSelect}
              {statusSelect}
              {sortSelect}
              {freshSelect}
            </div>
          )}
          {messageAlert}
          {listFailed
            ? loadError
            : (tourList ?? (
                <PageSkeleton
                  layout="list"
                  toolbar={false}
                  padded={false}
                  label="Loading web tours"
                />
              ))}
        </div>
        {overlays}
      </PageFrame>
    );
  }

  return (
    <main className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
      <header className={headerBar}>
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <h1 className="shrink-0 text-lg font-bold">Web tours</h1>
          <div className="flex items-center gap-2">
            {headerTools}
            <button
              type="button"
              onClick={() => void create()}
              disabled={creating}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-brand-blue-dark hover:bg-brand-blue-lighter disabled:opacity-60 ${focusRing}`}
              {...tourAttr('web-tours.new')}
            >
              {creating ? (
                <Spinner size="sm" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )}
              New web tour
            </button>
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-[1600px] flex-col gap-6 px-4 pt-6 sm:px-6">
        {messageAlert}
        {listFailed ? (
          loadError
        ) : tours === null ? (
          <PageSkeleton
            layout="list"
            padded={false}
            toolbar={false}
            searchBar
            label="Loading web tours"
          />
        ) : (
          <div className="flex flex-col gap-3">
            {tours.length > 0 && (
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {searchField}
                {siteSelect}
                {authorSelect}
                {statusSelect}
                {freshSelect}
                {sortSelect}
              </div>
            )}
            {tourList}
          </div>
        )}
      </div>
      {overlays}
    </main>
  );
};

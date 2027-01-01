import React, { useEffect, useState } from 'react';
import { Play, Search, Settings2, X } from 'lucide-react';
import {
  chromeMuted,
  focusRing,
  iconBtn,
  primaryBtn,
  secondaryBtn,
} from '@/components/common/lightChrome';
import {
  pageHost,
  TOUR_LIST_KEY,
  toursForPanel,
  type ListedTour,
  type TourListReply,
  type TourSavedReply,
  type TourStartReply,
} from '../tourList';
import {
  landingIndex,
  RESUME_PREFIX,
  RUN_PREFIX,
  type SavedPosition,
} from '../playback/savedPosition';
import { webToursUrl } from '../appOrigin';
import { FAILURE_TEXT } from './failureText';
import { FailureActions } from './FailureActions';
import { TourStepsPane } from './TourStepsPane';

const send = <T,>(msg: object): Promise<T> => chrome.runtime.sendMessage(msg);

const disabledLook = 'disabled:cursor-not-allowed disabled:opacity-50';

export function useActiveTab(): chrome.tabs.Tab | null {
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  useEffect(() => {
    const read = () =>
      void chrome.tabs.query({ active: true, currentWindow: true }).then(
        ([t]) => setTab(t ?? null),
        () => setTab(null)
      );
    read();
    const onUpdated = (
      _id: number,
      change: { url?: string; status?: string },
      t: chrome.tabs.Tab
    ) => {
      if (t.active && (change.url !== undefined || change.status)) read();
    };
    chrome.tabs.onActivated.addListener(read);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(read);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);
  return tab;
}

const movesPosition = (key: string) =>
  key === TOUR_LIST_KEY ||
  key.startsWith(RESUME_PREFIX) ||
  key.startsWith(RUN_PREFIX);

function useSavedPositions(): Record<string, SavedPosition> {
  const [saved, setSaved] = useState<Record<string, SavedPosition>>({});
  useEffect(() => {
    let newest = 0;
    const read = () => {
      const mine = ++newest;
      void send<TourSavedReply>({ type: 'tours/saved' }).then(
        (r) => {
          if (mine === newest) setSaved(r?.ok ? r.saved : {});
        },
        () => undefined
      );
    };
    read();
    const onChanged = (changes: Record<string, unknown>) => {
      if (Object.keys(changes).some(movesPosition)) read();
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      newest = -1;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, []);
  return saved;
}

const TourRow: React.FC<{
  tour: ListedTour;
  saved?: SavedPosition;
  resumeAt?: number;
  showHost: boolean;
  busy: boolean;
  disabled: boolean;
  onStart: () => void;
  onView: () => void;
}> = ({ tour, saved, resumeAt, showHost, busy, disabled, onStart, onView }) => {
  const title = tour.title || 'Untitled tour';
  return (
    <li className="flex items-center gap-3 py-2">
      <button
        type="button"
        className={`-mx-2 min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left hover:bg-slate-100 ${focusRing}`}
        aria-label={`View steps of ${title}`}
        title="View steps"
        onClick={onView}
      >
        <span className="block font-semibold wrap-anywhere">{title}</span>
        <span
          className={`block text-xs ${saved ? 'wrap-anywhere' : 'truncate'} ${chromeMuted}`}
        >
          {showHost ? `${tour.host} · ` : ''}
          {tour.steps === 1 ? '1 step' : `${tour.steps} steps`}
          {saved ? ` · Stopped at step ${saved.index + 1}` : ''}
        </span>
      </button>
      <button
        type="button"
        className={`${primaryBtn} inline-flex shrink-0 items-center gap-1.5 ${disabledLook}`}
        disabled={disabled}
        aria-label={
          resumeAt === undefined
            ? `Start ${title}`
            : `Resume ${title} at step ${resumeAt + 1}`
        }
        onClick={onStart}
      >
        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
        {busy ? 'Starting...' : resumeAt === undefined ? 'Start' : 'Resume'}
      </button>
    </li>
  );
};

export const ManageToursButton: React.FC<{ reply: TourListReply | null }> = ({
  reply,
}) =>
  reply?.ok && reply.list.admin ? (
    <button
      type="button"
      className={`${secondaryBtn} inline-flex items-center gap-1.5 border border-slate-200`}
      onClick={() => void chrome.tabs.create({ url: webToursUrl() })}
    >
      <Settings2 className="h-4 w-4" aria-hidden="true" />
      Manage tours
    </button>
  ) : null;

export const ToursTab: React.FC<{
  reply: TourListReply | null;
  onRetry: () => void;
  viewing: string | null;
  onView: (setId: string | null) => void;
}> = ({ reply, onRetry, viewing, onView }) => {
  const tab = useActiveTab();
  const positions = useSavedPositions();
  const [query, setQuery] = useState('');
  const [starting, setStarting] = useState<string | null>(null);
  const [error, setError] = useState('');

  if (!reply) {
    return (
      <p className={chromeMuted} aria-live="polite">
        Loading tours...
      </p>
    );
  }
  if (!reply.ok) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-slate-700">{FAILURE_TEXT[reply.why]}</p>
        <FailureActions why={reply.why} onRetry={onRetry} />
      </div>
    );
  }

  const host = pageHost(tab?.url);
  const { here, others } = toursForPanel(reply.list.tours, host, query);

  const resumeAt = (setId: string) => {
    const saved = positions[setId];
    return saved ? landingIndex(saved, tab?.url) : undefined;
  };

  const start = async (setId: string, stepIndex?: number) => {
    setStarting(setId);
    setError('');
    try {
      const out = await send<TourStartReply>({
        type: 'tours/start',
        setId,
        tabId: tab?.id ?? null,
        ...(stepIndex !== undefined ? { stepIndex } : {}),
      });
      if (!out.ok) setError(FAILURE_TEXT[out.why]);
    } catch {
      setError(FAILURE_TEXT.offline);
    } finally {
      setStarting(null);
    }
  };

  const viewed = viewing
    ? reply.list.tours.find((t) => t.id === viewing)
    : undefined;
  if (viewed) {
    return (
      <div className="flex flex-col gap-3">
        {error && (
          <p role="alert" className="text-brand-red-primary">
            {error}
          </p>
        )}
        <TourStepsPane
          tour={viewed}
          onBack={() => onView(null)}
          onStart={() => void start(viewed.id, positions[viewed.id]?.index)}
          onStartOver={() => void start(viewed.id)}
          resumeAt={resumeAt(viewed.id)}
          starting={starting === viewed.id}
          disabled={starting !== null}
          admin={reply.list.admin}
        />
      </div>
    );
  }

  const rows = (list: ListedTour[], showHost: boolean) => (
    <ul className="flex flex-col divide-y divide-slate-200 border-y border-slate-200">
      {list.map((t) => (
        <TourRow
          key={t.id}
          tour={t}
          saved={positions[t.id]}
          resumeAt={resumeAt(t.id)}
          showHost={showHost}
          busy={starting === t.id}
          disabled={starting !== null}
          onStart={() => void start(t.id, positions[t.id]?.index)}
          onView={() => onView(t.id)}
        />
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="Search tours"
          className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-9 font-medium text-slate-700 shadow-xs placeholder:text-slate-400 focus:border-brand-blue-primary/40 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/30 [&::-webkit-search-cancel-button]:appearance-none"
          placeholder="Search all tours"
          value={query}
          maxLength={100}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            className={`absolute right-1.5 top-1/2 -translate-y-1/2 ${iconBtn} p-1`}
            aria-label="Clear search"
            onClick={() => setQuery('')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-brand-red-primary">
          {error}
        </p>
      )}
      <section className="flex flex-col gap-2" aria-labelledby="tours-here">
        <h2 id="tours-here" className="text-sm font-semibold">
          {host ? `Tours for ${host}` : 'Tours for this page'}
        </h2>
        {here.length > 0 ? (
          rows(here, false)
        ) : (
          <p className={chromeMuted}>
            {query
              ? 'No tours for this site match your search.'
              : 'No tours for this site yet.'}
          </p>
        )}
      </section>
      {others.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="tours-other">
          <h2 id="tours-other" className="text-sm font-semibold">
            Other sites
          </h2>
          {rows(others, true)}
        </section>
      )}
    </div>
  );
};

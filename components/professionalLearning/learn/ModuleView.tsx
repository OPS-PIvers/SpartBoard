import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CircleCheck,
  ExternalLink,
  Flag,
  Info,
  Lock,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { LoaderMark } from '@/components/common/PageLoader';
import { TextAreaField, TextField } from '@/components/common/TextField';
import { logError } from '@/utils/logError';
import {
  MODULE_FORMATS,
  PART_KIND_LABELS,
  type LearningModule,
  type ModulePart,
} from '@/config/professionalLearningModules';
import {
  MAX_REFLECTION,
  attemptStatus,
  dateText,
  hoursText,
  learnerState,
  partNeedsWork,
  partSessionUrl,
  partStates,
  requirementText,
  SESSION_PART_KINDS,
  type AttemptStatus,
  type LearningProgress,
  type PartSession,
  type PartState,
} from '@/config/professionalLearningDelivery';
import {
  PL_CONTINUE_MESSAGE,
  PL_FRAME_READY_MESSAGE,
  RETURN_PART_PARAM,
} from '@/config/professionalLearning';
import { completePart, watchPartSessions } from '../data/learningDelivery';
import { PART_ICONS } from '../manage/partIcons';
import { StateBadge } from './ModuleRow';

/** How the module's Parts sit beside the open one: a rail on the left, or a row of steps across the top. */
export type PlayerLayout = 'rail' | 'steps';

/** The server's own message for a refused Part, or a plain retry line. */
const failText = (err: unknown): string => {
  const code =
    err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
  const message =
    err && typeof err === 'object' && 'message' in err
      ? String(err.message)
      : '';
  return ['functions/failed-precondition', 'functions/not-found'].includes(
    code
  ) && message
    ? message
    : "That part couldn't be saved. Try again.";
};

/** The Part a learner came back from, marked by the activity's Continue link. */
const returnedPartFromUrl = (): string =>
  new URLSearchParams(window.location.search).get(RETURN_PART_PARAM) ?? '';

/** A code from a presenter's QR link, for the Event Part it opens. */
const codeFromUrl = (): string =>
  new URLSearchParams(window.location.search).get('code') ?? '';

const timeText = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

const whenText = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

interface PartProps {
  moduleId: string;
  part: ModulePart;
  index: number;
  count: number;
  state: PartState;
  doneAt?: number;
  doneText?: string;
  doneScore?: number;
  /** When the learner checked in to an Event Part. */
  checkedInAt?: number;
  /** Where the learner stands with a capped Part's attempts. */
  attempts: AttemptStatus | null;
  /** Who to ask for another attempt. */
  author: string;
  /** Where an activity Part opens, or null when it has none yet. */
  activityUrl: string | null;
  /** The learner just came back to this Part from its activity. */
  returned: boolean;
  /** Opens the next Part, or null on the last one. */
  onNext: (() => void) | null;
  /** The module's activity sessions haven't loaded yet. */
  loading: boolean;
}

/** The open Part: its activity plays here, in the page. */
const PartPanel: React.FC<PartProps> = ({
  moduleId,
  part,
  index,
  count,
  state,
  doneAt,
  doneText,
  doneScore,
  checkedInAt,
  attempts,
  author,
  activityUrl,
  returned,
  onNext,
  loading,
}) => {
  const [text, setText] = useState('');
  const [code, setCode] = useState(() =>
    part.kind === 'event' ? codeFromUrl() : ''
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = String(index + 1);
  const activity = SESSION_PART_KINDS.includes(part.kind);
  const available =
    part.kind === 'link' ||
    part.kind === 'reflection' ||
    part.kind === 'event' ||
    !!activityUrl;
  const playable =
    activity && !!activityUrl && !(state === 'open' && attempts?.stuck);

  const finish = async (reply?: { text?: string; code?: string }) => {
    setBusy(true);
    setError(null);
    try {
      await completePart(moduleId, part.id, reply);
      if (reply?.code) setCode('');
    } catch (err) {
      logError('ProfessionalLearning complete part', err, {
        moduleId,
        partId: part.id,
      });
      setError(failText(err));
    } finally {
      setBusy(false);
    }
  };

  const openLink = () => {
    if (part.url) window.open(part.url, '_blank', 'noopener,noreferrer');
    void finish();
  };

  // An activity that only needs opening is done once it shows here.
  const markViewed = useEffectEvent(() => {
    if (state === 'open' && !partNeedsWork(part)) void finish();
  });
  useEffect(() => {
    if (!playable) return;
    const timer = window.setTimeout(markViewed, 0);
    return () => window.clearTimeout(timer);
  }, [playable, part.id]);

  const frameRef = useRef<HTMLIFrameElement>(null);
  // One loader covers the frame until the activity inside has finished loading.
  const [readyUrl, setReadyUrl] = useState<string | null>(null);
  const frameReady = !!activityUrl && readyUrl === activityUrl;
  // The activity's own Continue button, inside the page, checks the work.
  const onContinue = useEffectEvent((e: MessageEvent) => {
    if (
      e.origin !== window.location.origin ||
      e.source !== frameRef.current?.contentWindow
    ) {
      return;
    }
    const data: unknown = e.data;
    if (!data || typeof data !== 'object' || !('type' in data)) return;
    if (data.type === PL_FRAME_READY_MESSAGE) {
      setReadyUrl(activityUrl ?? null);
      return;
    }
    if (data.type !== PL_CONTINUE_MESSAGE) return;
    setReadyUrl(activityUrl ?? null);
    if (state === 'open' && partNeedsWork(part) && !attempts?.stuck) {
      void finish();
    } else if (state === 'done') {
      onNext?.();
    }
  });
  useEffect(() => {
    if (!playable) return;
    const listener = (e: MessageEvent) => onContinue(e);
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [playable]);

  // A frame that never reports ready still shows after a short wait.
  const fallbackTimer = useRef<number | undefined>(undefined);
  const onFrameLoad = () => {
    window.clearTimeout(fallbackTimer.current);
    const url = activityUrl ?? null;
    fallbackTimer.current = window.setTimeout(() => setReadyUrl(url), 8000);
  };
  useEffect(() => () => window.clearTimeout(fallbackTimer.current), []);

  // Continue from an activity opened in its own tab lands here: check the work once.
  const returnChecked = useRef(false);
  const checkReturned = useEffectEvent(() => {
    if (returnChecked.current) return;
    returnChecked.current = true;
    if (state === 'open' && partNeedsWork(part) && !attempts?.stuck) {
      void finish();
    }
  });
  const ready = returned && activity && !!activityUrl;
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(checkReturned, 0);
    return () => window.clearTimeout(timer);
  }, [ready]);

  const status = [
    state === 'done' && doneAt ? `Done ${dateText(doneAt)}` : '',
    state === 'done' && doneScore !== undefined
      ? `Score ${Math.round(doneScore)}%`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const attemptLine = [
    attempts && attempts.allowed > 0 && state === 'open'
      ? `Attempt ${attempts.next} of ${attempts.allowed}.`
      : '',
    attempts?.waitUntil
      ? `Your next attempt opens ${whenText(attempts.waitUntil)}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-slate-200 bg-white px-6 py-4">
        <div className="flex min-w-60 flex-1 flex-col gap-1">
          <p className="text-xs font-semibold text-slate-500">
            {`Part ${index + 1} of ${count} · ${PART_KIND_LABELS[part.kind]}`}
          </p>
          <h2 className="text-lg font-bold break-words text-slate-900">
            {part.title || PART_KIND_LABELS[part.kind]}
          </h2>
          <p
            className={`flex items-center gap-1.5 text-sm font-medium ${
              state === 'done' ? 'text-emerald-700' : 'text-slate-700'
            }`}
            {...tourFieldAttr(
              'learning.part-requirement-line',
              'learning',
              key
            )}
          >
            {state === 'done' ? (
              <>
                <Check className="h-4 w-4 shrink-0" aria-hidden />
                {status || 'Done'}
              </>
            ) : (
              <>
                {requirementText(part)}
                {attemptLine && (
                  <span className="font-normal text-slate-600">
                    {attemptLine}
                  </span>
                )}
              </>
            )}
          </p>
          {part.prompt && (
            <p className="mt-1 max-w-3xl whitespace-pre-wrap text-sm text-slate-700">
              {part.prompt}
            </p>
          )}
        </div>
        {state === 'done' && onNext && (
          <Button
            textCase="sentence"
            onClick={onNext}
            {...tourAttr('learning.part-next')}
          >
            {index + 1 === count ? 'Finish' : 'Next part'}
            <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
          </Button>
        )}
      </header>
      {playable && activityUrl && (
        <div className="relative flex min-h-[28rem] flex-1 flex-col">
          <iframe
            ref={frameRef}
            key={activityUrl}
            title={part.title || PART_KIND_LABELS[part.kind]}
            src={activityUrl}
            onLoad={onFrameLoad}
            className={`w-full flex-1 border-0 bg-white ${frameReady ? '' : 'invisible'}`}
            allow="autoplay; fullscreen; microphone; clipboard-write"
            {...tourFieldAttr('learning.part-activity', 'learning', key)}
          />
          {!frameReady && (
            <div
              role="status"
              aria-label="Loading"
              className="absolute inset-0 flex items-center justify-center bg-white"
            >
              <LoaderMark />
            </div>
          )}
        </div>
      )}
      {state === 'open' && !available && loading && (
        <div
          role="status"
          aria-label="Loading"
          className="flex min-h-[28rem] flex-1 items-center justify-center bg-white"
        >
          <LoaderMark />
        </div>
      )}
      <div
        className={`flex flex-col gap-4 p-4 sm:p-6 ${playable || loading ? 'empty:hidden' : 'flex-1'}`}
      >
        {error && (
          <p
            role="alert"
            className="text-sm font-medium text-brand-red-primary"
          >
            {error}
          </p>
        )}
        {state === 'open' && activity && attempts?.stuck && (
          <p className="py-12 text-center text-sm font-medium text-slate-700">
            {`You have used all ${attempts.allowed} attempts. Ask ${author || 'the module’s author'} for another attempt.`}
          </p>
        )}
        {state === 'open' && part.kind === 'link' && (
          <div className="flex justify-center py-12">
            <Button
              textCase="sentence"
              icon={<ExternalLink className="h-4 w-4" />}
              isLoading={busy}
              disabled={busy || !part.url}
              onClick={openLink}
              {...tourFieldAttr('learning.part-open-link', 'learning', key)}
            >
              Open link
            </Button>
          </div>
        )}
        {state === 'open' && part.kind === 'reflection' && (
          <div className="flex flex-col gap-3">
            <TextAreaField
              className="w-full"
              value={text}
              onChange={setText}
              label="Reflection"
              labelHidden
              rows={8}
              maxLength={MAX_REFLECTION}
              anchor={tourFieldAttr(
                'learning.part-reflection',
                'learning',
                key
              )}
            />
            <div className="flex justify-center">
              <Button
                textCase="sentence"
                isLoading={busy}
                disabled={busy || !text.trim()}
                onClick={() => void finish({ text })}
                {...tourFieldAttr('learning.part-submit', 'learning', key)}
              >
                Submit
              </Button>
            </div>
          </div>
        )}
        {state === 'open' && part.kind === 'event' && (
          <form
            className="flex flex-col items-center gap-3 py-12"
            onSubmit={(e) => {
              e.preventDefault();
              void finish({ code });
            }}
          >
            <p className="text-sm text-slate-600">
              {checkedInAt
                ? `Checked in at ${timeText(checkedInAt)}. Enter the check-out code at the end.`
                : 'Enter the check-in code the presenter shows.'}
            </p>
            <div className="flex items-end gap-2">
              <TextField
                label={checkedInAt ? 'Check-out code' : 'Check-in code'}
                labelHidden
                placeholder={checkedInAt ? 'Check-out code' : 'Check-in code'}
                value={code}
                onChange={setCode}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={12}
                className="w-44"
                anchor={tourFieldAttr(
                  'learning.part-event-code',
                  'learning',
                  key
                )}
              />
              <Button
                type="submit"
                textCase="sentence"
                isLoading={busy}
                disabled={busy || !code.trim()}
                {...tourFieldAttr(
                  'learning.part-event-submit',
                  'learning',
                  key
                )}
              >
                {checkedInAt ? 'Check out' : 'Check in'}
              </Button>
            </div>
          </form>
        )}
        {state === 'done' && doneText && (
          <p className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
            {doneText}
          </p>
        )}
        {state === 'done' && !playable && !doneText && (
          <p className="py-12 text-center text-sm text-slate-600">
            You finished this part.
          </p>
        )}
        {state === 'open' && !available && !loading && (
          <p className="py-12 text-center text-sm text-slate-600">
            This part isn&apos;t available yet.
          </p>
        )}
      </div>
    </div>
  );
};

interface Props {
  module: LearningModule;
  progress: LearningProgress | undefined;
  dueAt: number | null;
  now: number;
  onClose: () => void;
  layout?: PlayerLayout;
}

/** One module as a staff member takes it, with its activity sessions watched. */
export const ModuleView: React.FC<Props> = (props) => {
  const { module } = props;
  const [sessions, setSessions] = useState<Map<string, PartSession> | null>(
    null
  );
  const hasActivity = module.parts.some((p) =>
    SESSION_PART_KINDS.includes(p.kind)
  );
  useEffect(() => {
    if (!hasActivity) return;
    return watchPartSessions(module.id, setSessions, (err) => {
      logError('ProfessionalLearning watch activities', err, {
        moduleId: module.id,
      });
      setSessions(new Map());
    });
  }, [module.id, hasActivity]);
  return (
    <ModuleParts
      {...props}
      sessions={sessions ?? new Map()}
      sessionsReady={!hasActivity || sessions !== null}
    />
  );
};

const OVERVIEW = '';
const FINISH = 'finish';

/** The module's overview and its Parts in order, each done, open or locked (L8), with the selected one playing beside them. */
export const ModuleParts: React.FC<
  Props & { sessions: Map<string, PartSession>; sessionsReady?: boolean }
> = ({
  module,
  progress,
  dueAt,
  now,
  sessions,
  sessionsReady = true,
  layout = 'rail',
  onClose,
}) => {
  const states = partStates(module.parts, progress);
  const [returnedPart] = useState(returnedPartFromUrl);
  const started = Object.keys(progress?.parts ?? {}).length > 0;
  const firstOpen = module.parts.find((_, i) => states[i] === 'open');
  const [selected, setSelected] = useState<string>(() =>
    module.parts.some((p) => p.id === returnedPart)
      ? returnedPart
      : started
        ? (firstOpen?.id ?? OVERVIEW)
        : OVERVIEW
  );
  const allDone = module.parts.length > 0 && states.every((s) => s === 'done');
  // Finishing the last part opens the finish screen.
  const [wasAllDone, setWasAllDone] = useState(allDone);
  if (allDone !== wasAllDone) {
    setWasAllDone(allDone);
    if (allDone) setSelected(FINISH);
  }
  const index = module.parts.findIndex((p) => p.id === selected);
  const part =
    index >= 0 && states[index] !== 'locked' ? module.parts[index] : null;
  const format = MODULE_FORMATS.find((f) => f.id === module.format)?.label;
  const doneCount = states.filter((s) => s === 'done').length;
  const state = learnerState(progress, dueAt, now);
  const meta = [
    hoursText(module.hours),
    format ?? '',
    dueAt !== null ? `Due ${dateText(dueAt)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const nextOf = (i: number) => {
    const next = module.parts.findIndex(
      (_, j) => j > i && states[j] !== 'locked' && states[j] !== 'done'
    );
    const target = next >= 0 ? next : i + 1;
    if (target >= module.parts.length) {
      return allDone ? () => setSelected(FINISH) : null;
    }
    return states[target] !== 'locked'
      ? () => setSelected(module.parts[target].id)
      : null;
  };

  const items = [
    {
      id: OVERVIEW,
      icon: null as (typeof PART_ICONS)[keyof typeof PART_ICONS] | null,
      title: 'Overview',
      sub: '',
      state: 'open' as PartState,
      n: 0,
    },
    ...module.parts.map((p, i) => ({
      id: p.id,
      icon: PART_ICONS[p.kind],
      title: p.title || PART_KIND_LABELS[p.kind],
      sub:
        states[i] === 'locked'
          ? `${PART_KIND_LABELS[p.kind]} · Locked`
          : PART_KIND_LABELS[p.kind],
      state: states[i],
      n: i + 1,
    })),
    {
      id: FINISH,
      icon: null as (typeof PART_ICONS)[keyof typeof PART_ICONS] | null,
      title: 'Finish',
      sub: allDone ? '' : 'Locked',
      state: (allDone ? 'done' : 'locked') as PartState,
      n: -1,
    },
  ];

  const marker = (it: (typeof items)[number], isSelected: boolean) => (
    <span
      aria-hidden
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
        it.state === 'done'
          ? 'bg-emerald-100 text-emerald-700'
          : it.state === 'locked'
            ? 'bg-slate-100 text-slate-400'
            : isSelected
              ? 'bg-white text-brand-blue-primary'
              : 'bg-brand-blue-primary/10 text-brand-blue-primary'
      }`}
    >
      {it.state === 'done' ? (
        <Check className="h-3.5 w-3.5" />
      ) : it.state === 'locked' ? (
        <Lock className="h-3.5 w-3.5" />
      ) : it.n === 0 ? (
        <Info className="h-3.5 w-3.5" />
      ) : it.n < 0 ? (
        <Flag className="h-3.5 w-3.5" />
      ) : (
        it.n
      )}
    </span>
  );

  const itemButton = (it: (typeof items)[number], compact: boolean) => {
    const isSelected = selected === it.id;
    const locked = it.state === 'locked';
    return (
      <button
        type="button"
        disabled={locked}
        aria-current={isSelected ? 'step' : undefined}
        aria-label={
          it.n > 0
            ? `Part ${it.n}: ${it.title}${it.state === 'done' ? ', done' : locked ? ', locked' : ''}`
            : `${it.title}${locked ? ', locked' : ''}`
        }
        onClick={() => setSelected(it.id)}
        className={`flex w-full items-center gap-3 text-left transition-colors [-webkit-tap-highlight-color:transparent] ${
          compact ? 'rounded-lg px-3 py-2' : 'px-4 py-3'
        } ${
          isSelected
            ? 'bg-brand-blue-primary text-white'
            : locked
              ? 'cursor-not-allowed text-slate-400'
              : 'text-slate-900 hover:bg-slate-50'
        }`}
        {...(it.n < 0
          ? tourAttr('learning.module-finish-select')
          : tourFieldAttr('learning.part-select', 'learning', String(it.n)))}
      >
        {marker(it, isSelected)}
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={`text-sm font-semibold break-words ${compact ? 'whitespace-nowrap' : ''}`}
          >
            {it.title}
          </span>
          {it.sub && !compact && (
            <span
              className={`flex items-center gap-1.5 text-xs ${isSelected ? 'text-white/80' : locked ? 'text-slate-400' : 'text-slate-600'}`}
            >
              {it.icon && (
                <it.icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              )}
              {it.sub}
            </span>
          )}
        </span>
      </button>
    );
  };

  const overview = (
    <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
      <StateBadge state={state} />
      <h2 className="max-w-3xl text-2xl font-bold text-slate-900">
        {module.title || 'Untitled module'}
      </h2>
      <p className="text-sm text-slate-600">{meta}</p>
      {module.objective && (
        <p className="max-w-3xl whitespace-pre-wrap text-left text-sm leading-6 text-slate-700">
          {module.objective}
        </p>
      )}
      <p className="text-sm text-slate-600">
        {`${doneCount} of ${module.parts.length} parts done`}
      </p>
      {firstOpen && (
        <Button
          textCase="sentence"
          onClick={() => setSelected(firstOpen.id)}
          {...tourAttr('learning.module-start')}
        >
          {started ? 'Continue' : 'Start'}
          <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
        </Button>
      )}
    </div>
  );

  const finished = (
    <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
      <CircleCheck className="h-12 w-12 text-emerald-600" aria-hidden />
      <h2 className="max-w-3xl text-2xl font-bold text-slate-900">
        You finished this module
      </h2>
      <p className="text-sm text-slate-600">
        {[
          progress?.completedAt
            ? `Completed ${dateText(progress.completedAt)}`
            : '',
          hoursText(module.hours),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="max-w-xl text-sm text-slate-700">
        Find it under Completed, with its certificate.
      </p>
      <Button
        textCase="sentence"
        onClick={onClose}
        {...tourAttr('learning.module-finish-continue')}
      >
        Continue
        <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
      </Button>
    </div>
  );

  const panel = part ? (
    <PartPanel
      key={part.id}
      moduleId={module.id}
      part={part}
      index={index}
      count={module.parts.length}
      state={states[index]}
      doneAt={progress?.parts[part.id]?.at}
      doneText={progress?.parts[part.id]?.text}
      doneScore={progress?.parts[part.id]?.score}
      checkedInAt={progress?.checkedIn?.[part.id]}
      attempts={attemptStatus(part, progress?.attempts?.[part.id], now)}
      author={module.ownerName}
      activityUrl={partSessionUrl(
        part,
        sessions.get(part.id),
        window.location.origin
      )}
      returned={part.id === returnedPart}
      loading={!sessionsReady}
      onNext={nextOf(index)}
    />
  ) : selected === FINISH && allDone ? (
    finished
  ) : (
    overview
  );

  if (layout === 'steps') {
    return (
      <div
        data-module-player="steps"
        className="flex min-h-full flex-1 flex-col"
      >
        <div className="flex flex-col gap-2 border-b border-slate-200 bg-white px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-sm font-semibold break-words text-slate-900">
              {module.title || 'Untitled module'}
            </p>
            <p className="text-xs font-medium text-slate-600">
              {`${doneCount} of ${module.parts.length} parts done`}
            </p>
          </div>
          <ol aria-label="Parts" className="flex gap-1 overflow-x-auto pb-1">
            {items.map((it) => (
              <li key={it.id || 'overview'} className="shrink-0">
                {itemButton(it, true)}
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-1 flex-col bg-slate-50">{panel}</div>
      </div>
    );
  }

  return (
    <div
      data-module-player="rail"
      className="flex min-h-full flex-1 flex-col md:flex-row"
    >
      <nav
        aria-label="Parts"
        className="flex shrink-0 flex-col border-b border-slate-200 bg-white md:w-72 md:border-r md:border-b-0"
      >
        <div className="flex flex-col gap-2 border-b border-slate-200 px-4 py-3">
          <p className="text-sm font-bold break-words text-slate-900">
            {module.title || 'Untitled module'}
          </p>
          <p className="text-xs text-slate-600">
            {`${doneCount} of ${module.parts.length} parts done`}
          </p>
        </div>
        <ol className="flex flex-col divide-y divide-slate-100">
          {items.map((it) => (
            <li key={it.id || 'overview'}>{itemButton(it, false)}</li>
          ))}
        </ol>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col bg-slate-50">{panel}</div>
    </div>
  );
};

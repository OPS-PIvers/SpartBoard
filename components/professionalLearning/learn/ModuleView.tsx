import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CircleCheck,
  Clock,
  ExternalLink,
  Flag,
  Info,
  Lock,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { PageNavButton, PageNavRail } from '@/components/common/PageNavRail';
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
  durationText,
  FRESH_PART_KINDS,
  hoursText,
  learnerState,
  partNeedsWork,
  partSessionUrl,
  partStates,
  requirementLine,
  requirementText,
  SESSION_PART_KINDS,
  type AttemptStatus,
  type LearningProgress,
  type PartSession,
  type PartState,
  type PartUpload,
} from '@/config/professionalLearningDelivery';
import {
  PL_CONTINUE_MESSAGE,
  PL_FRAME_READY_MESSAGE,
  RETURN_PART_PARAM,
} from '@/config/professionalLearning';
import {
  completePart,
  freshStartPart,
  openModule,
  watchPartSessions,
} from '../data/learningDelivery';
import { FeedbackPart } from './FeedbackPart';
import { UploadedFile, UploadPart } from './UploadPart';
import { failText, usePartUploads, type PartUploads } from './usePartUploads';
import { StateBadge } from './ModuleRow';
import { formatMonthDayYear as dateText } from '@/utils/formatDates';
import { formatClockTime } from '@/utils/formatDates';

const railRequirement = (
  part: ModulePart,
  state: PartState,
  score: number | undefined
): string =>
  state === 'done'
    ? score !== undefined
      ? `Done · Score ${Math.round(score)}%`
      : 'Done'
    : requirementLine(part);

const canTakeAgain = (err: unknown): boolean =>
  !!err &&
  typeof err === 'object' &&
  'details' in err &&
  !!err.details &&
  typeof err.details === 'object' &&
  'takeAgain' in err.details &&
  err.details.takeAgain === true;

const returnedPartFromUrl = (): string =>
  new URLSearchParams(window.location.search).get(RETURN_PART_PARAM) ?? '';

const codeFromUrl = (): string =>
  new URLSearchParams(window.location.search).get('code') ?? '';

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
  doneFile?: PartUpload;
  checkedInAt?: number;
  attempts: AttemptStatus | null;
  author: string;
  activityUrl: string | null;
  repeatCycle: boolean;
  returned: boolean;
  onNext: (() => void) | null;
  loading: boolean;
  uploads: PartUploads;
}

const PartPanel: React.FC<PartProps> = ({
  moduleId,
  part,
  index,
  count,
  state,
  doneAt,
  doneText,
  doneScore,
  doneFile,
  checkedInAt,
  attempts,
  author,
  activityUrl,
  repeatCycle,
  returned,
  onNext,
  loading,
  uploads,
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
    part.kind === 'upload' ||
    part.kind === 'event' ||
    part.kind === 'feedback' ||
    !!activityUrl;
  const playable =
    activity && !!activityUrl && !(state === 'open' && attempts?.stuck);
  const needsFresh =
    repeatCycle &&
    state === 'open' &&
    FRESH_PART_KINDS.includes(part.kind) &&
    partNeedsWork(part) &&
    !!activityUrl;
  const [freshUrl, setFreshUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!needsFresh || !activityUrl) return;
    let live = true;
    freshStartPart(moduleId, part.id)
      .catch(() => freshStartPart(moduleId, part.id))
      .catch((err: unknown) => {
        logError('ProfessionalLearning fresh start part', err, {
          moduleId,
          partId: part.id,
        });
      })
      .finally(() => {
        if (live) setFreshUrl(activityUrl);
      });
    return () => {
      live = false;
    };
  }, [needsFresh, moduleId, part.id, activityUrl]);
  const frameUrl = needsFresh && freshUrl !== activityUrl ? null : activityUrl;

  const finish = async (reply?: {
    text?: string;
    code?: string;
    ratings?: Record<string, number>;
  }): Promise<{ takeAgain: boolean }> => {
    setBusy(true);
    setError(null);
    try {
      await completePart(moduleId, part.id, reply);
      if (reply?.code) setCode('');
      return { takeAgain: false };
    } catch (err) {
      logError('ProfessionalLearning complete part', err, {
        moduleId,
        partId: part.id,
      });
      setError(failText(err));
      return { takeAgain: canTakeAgain(err) };
    } finally {
      setBusy(false);
    }
  };

  const openLink = () => {
    if (part.url) window.open(part.url, '_blank', 'noopener,noreferrer');
    void finish();
  };

  const markViewed = useEffectEvent(() => {
    if (state === 'open' && !partNeedsWork(part)) void finish();
  });
  useEffect(() => {
    if (!playable) return;
    const timer = window.setTimeout(markViewed, 0);
    return () => window.clearTimeout(timer);
  }, [playable, part.id]);

  const frameRef = useRef<HTMLIFrameElement>(null);
  const [readyFrame, setReadyFrame] = useState<string | null>(null);
  const [replays, setReplays] = useState(0);
  const frameKey = `${replays}:${activityUrl ?? ''}`;
  const frameReady = !!activityUrl && readyFrame === frameKey;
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
      setReadyFrame(frameKey);
      return;
    }
    if (data.type !== PL_CONTINUE_MESSAGE) return;
    setReadyFrame(frameKey);
    if (state === 'open' && partNeedsWork(part) && !attempts?.stuck) {
      void finish().then(({ takeAgain }) => {
        if (takeAgain) setReplays((n) => n + 1);
      });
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

  useEffect(() => {
    if (!frameUrl) return;
    const timer = window.setTimeout(() => setReadyFrame(frameKey), 8000);
    return () => window.clearTimeout(timer);
  }, [frameUrl, frameKey]);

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
          {frameUrl && (
            <iframe
              ref={frameRef}
              key={frameKey}
              title={part.title || PART_KIND_LABELS[part.kind]}
              src={frameUrl}
              className={`w-full flex-1 border-0 bg-white ${frameReady ? '' : 'invisible'}`}
              allow="autoplay; fullscreen; microphone; clipboard-write"
              {...tourFieldAttr('learning.part-activity', 'learning', key)}
            />
          )}
          {(!frameReady || !frameUrl) && (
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
        {state === 'open' && part.kind === 'feedback' && (
          <FeedbackPart
            anchorKey={key}
            statements={part.statements ?? []}
            busy={busy}
            onSubmit={(ratings) => void finish({ ratings })}
          />
        )}
        {state === 'open' && part.kind === 'upload' && (
          <UploadPart
            anchorKey={key}
            upload={uploads.states[part.id]}
            onPick={(drive, file) => void uploads.pick(part.id, drive, file)}
            onRetry={() => void uploads.retry(part.id)}
          />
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
                ? `Checked in at ${formatClockTime(checkedInAt)}. Enter the check-out code at the end.`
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
        {state === 'done' && doneFile && (
          <UploadedFile file={doneFile} anchorKey={key} />
        )}
        {state === 'done' && !playable && !doneText && !doneFile && (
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
  repeatCycle?: boolean;
  dueAt: number | null;
  now: number;
  onClose: () => void;
}

export const ModuleView: React.FC<Props> = (props) => {
  const { module } = props;
  const [sessions, setSessions] = useState<Map<string, PartSession> | null>(
    null
  );
  const hasActivity = module.parts.some((p) =>
    SESSION_PART_KINDS.includes(p.kind)
  );
  const opens =
    module.status === 'published' && props.progress?.state !== 'completed';
  const completesAt = props.progress?.completesAt ?? null;
  useEffect(() => {
    if (!opens) return;
    let live = true;
    let timer = 0;
    const open = () => {
      openModule(module.id)
        .then((state) => {
          if (live && completesAt !== null && state === 'in-progress') {
            timer = window.setTimeout(open, HELD_RECHECK_MS);
          }
        })
        .catch((err: unknown) => {
          logError('ProfessionalLearning open module', err, {
            moduleId: module.id,
          });
        });
    };
    if (completesAt === null) open();
    else {
      timer = window.setTimeout(
        open,
        Math.max(0, completesAt - Date.now()) + 1000
      );
    }
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [module.id, opens, completesAt]);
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

const HELD_RECHECK_MS = 45_000;
const OVERVIEW = '';
const FINISH = 'finish';

export const ModuleParts: React.FC<
  Props & { sessions: Map<string, PartSession>; sessionsReady?: boolean }
> = ({
  module,
  progress,
  repeatCycle = false,
  dueAt,
  now,
  sessions,
  sessionsReady = true,
  onClose,
}) => {
  const states = partStates(module.parts, progress);
  const uploads = usePartUploads(
    module.id,
    module.parts.filter((_, i) => states[i] === 'done').map((p) => p.id)
  );
  const [returnedPart] = useState(returnedPartFromUrl);
  const started = Object.keys(progress?.parts ?? {}).length > 0;
  const firstOpen = module.parts.find((_, i) => states[i] === 'open');
  const allDone = module.parts.length > 0 && states.every((s) => s === 'done');
  const [selected, setSelected] = useState<string>(() =>
    module.parts.some((p) => p.id === returnedPart)
      ? returnedPart
      : allDone && progress?.state !== 'completed'
        ? FINISH
        : started
          ? (firstOpen?.id ?? OVERVIEW)
          : OVERVIEW
  );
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
      title: 'Overview',
      sub: '',
      req: '',
      state: 'open' as PartState,
      n: 0,
    },
    ...module.parts.map((p, i) => ({
      id: p.id,
      title: p.title || PART_KIND_LABELS[p.kind],
      sub: PART_KIND_LABELS[p.kind],
      req: railRequirement(p, states[i], progress?.parts[p.id]?.score),
      state: states[i],
      n: i + 1,
    })),
    {
      id: FINISH,
      title: 'Finish',
      sub: '',
      req: '',
      state: (allDone ? 'done' : 'locked') as PartState,
      n: -1,
    },
  ];

  const marker = (it: (typeof items)[number], isSelected: boolean) => (
    <span
      aria-hidden
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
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

  const itemButton = (it: (typeof items)[number]) => {
    const isSelected = selected === it.id;
    const locked = it.state === 'locked';
    const line = [it.sub, it.req].filter(Boolean).join(' · ');
    return (
      <PageNavButton
        key={it.id || 'overview'}
        label={it.title}
        leading={marker(it, isSelected)}
        selected={isSelected}
        disabled={locked}
        nowrapOnPhone
        onClick={() => setSelected(it.id)}
        ariaLabel={
          it.n > 0
            ? `Part ${it.n}: ${it.title}${it.state === 'done' ? ', done' : locked ? ', locked' : ''}`
            : `${it.title}${locked ? ', locked' : ''}`
        }
        status={
          line
            ? { label: line, tone: it.state === 'done' ? 'done' : 'quiet' }
            : undefined
        }
        anchor={
          it.n < 0
            ? tourAttr('learning.module-finish-select')
            : tourFieldAttr('learning.part-select', 'learning', String(it.n))
        }
      />
    );
  };

  const overview = (
    <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
      {state !== 'not-started' && <StateBadge state={state} />}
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

  const waitMinutes =
    progress?.state !== 'completed' && progress?.completesAt
      ? (progress.completesAt - now) / 60_000
      : null;
  const minimum = `This module has a minimum time of ${durationText(module.minMinutes)}.`;
  const waiting = (
    <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
      <Clock className="h-12 w-12 text-slate-500" aria-hidden />
      <h2 className="max-w-3xl text-2xl font-bold text-slate-900">
        Your work is saved
      </h2>
      <p className="max-w-xl text-sm text-slate-700">
        {waitMinutes !== null && waitMinutes > 0
          ? `${minimum} Open this module again in ${durationText(waitMinutes)} to finish.`
          : `${minimum} Open this module again to finish.`}
      </p>
      <Button
        textCase="sentence"
        onClick={onClose}
        {...tourAttr('learning.module-wait-continue')}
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
      doneFile={progress?.parts[part.id]?.file}
      checkedInAt={progress?.checkedIn?.[part.id]}
      attempts={attemptStatus(part, progress?.attempts?.[part.id], now)}
      author={module.ownerName}
      activityUrl={partSessionUrl(
        part,
        sessions.get(part.id),
        window.location.origin
      )}
      repeatCycle={repeatCycle}
      returned={part.id === returnedPart}
      loading={!sessionsReady}
      onNext={nextOf(index)}
      uploads={uploads}
    />
  ) : selected === FINISH && allDone ? (
    progress?.state === 'completed' ? (
      finished
    ) : (
      waiting
    )
  ) : (
    overview
  );

  return (
    <div
      data-module-player="rail"
      data-page-bleed="rail"
      className="flex min-h-full flex-1 flex-col md:flex-row"
    >
      <PageNavRail
        label="Parts"
        header={
          <div className="flex flex-col gap-1 border-b border-slate-200 px-4 py-3">
            <p className="text-sm font-bold break-words text-slate-900">
              {module.title || 'Untitled module'}
            </p>
            <p className="text-xs text-slate-600">
              {`${doneCount} of ${module.parts.length} parts done`}
            </p>
          </div>
        }
      >
        {items.map(itemButton)}
      </PageNavRail>
      <div className="flex min-w-0 flex-1 flex-col bg-slate-50">{panel}</div>
    </div>
  );
};

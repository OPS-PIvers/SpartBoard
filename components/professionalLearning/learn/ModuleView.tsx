import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ArrowLeft, Check, ExternalLink } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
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
  SESSION_PART_KINDS,
  type AttemptStatus,
  type LearningProgress,
  type PartSession,
  type PartState,
} from '@/config/professionalLearningDelivery';
import { RETURN_PART_PARAM } from '@/config/professionalLearning';
import { completePart, watchPartSessions } from '../data/learningDelivery';
import { PART_ICONS } from '../manage/partIcons';
import { StateBadge } from './ModuleRow';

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
    : "That Part couldn't be saved. Try again.";
};

interface PartProps {
  moduleId: string;
  part: ModulePart;
  index: number;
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
}

/** The Part a learner came back from, marked by the activity's Back to module link. */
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

const PartRow: React.FC<PartProps> = ({
  moduleId,
  part,
  index,
  state,
  doneAt,
  doneText,
  doneScore,
  checkedInAt,
  attempts,
  author,
  activityUrl,
  returned,
}) => {
  const [text, setText] = useState('');
  const [code, setCode] = useState(() =>
    part.kind === 'event' ? codeFromUrl() : ''
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [awaitingReturn, setAwaitingReturn] = useState(false);
  const Icon = PART_ICONS[part.kind];
  const key = String(index + 1);
  const activity = SESSION_PART_KINDS.includes(part.kind);
  const available =
    part.kind === 'link' ||
    part.kind === 'reflection' ||
    part.kind === 'event' ||
    !!activityUrl;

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

  const openActivity = () => {
    if (!activityUrl) return;
    window.open(activityUrl, '_blank', 'noopener,noreferrer');
    if (partNeedsWork(part)) setAwaitingReturn(true);
    else void finish();
  };

  // Back to module from the activity lands here: show this Part, then check the work once its activity loads.
  const rowRef = useRef<HTMLLIElement>(null);
  const returnChecked = useRef(false);
  useEffect(() => {
    if (returned) rowRef.current?.scrollIntoView({ block: 'center' });
  }, [returned]);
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

  // Coming back from the activity tab checks the work once.
  const checkOnReturn = useEffectEvent(() => {
    setAwaitingReturn(false);
    void finish();
  });
  useEffect(() => {
    if (!awaitingReturn || state !== 'open') return;
    window.addEventListener('focus', checkOnReturn);
    return () => window.removeEventListener('focus', checkOnReturn);
  }, [awaitingReturn, state]);

  return (
    <li
      ref={rowRef}
      className={`flex flex-col gap-3 rounded-xl border bg-white p-4 ${
        returned
          ? 'border-brand-blue-primary ring-2 ring-brand-blue-primary/20'
          : 'border-slate-200'
      }`}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
            state === 'done'
              ? 'bg-emerald-100 text-emerald-700'
              : state === 'open'
                ? 'bg-brand-blue-primary text-white'
                : 'bg-slate-100 text-slate-500'
          }`}
        >
          {state === 'done' ? <Check className="h-4 w-4" /> : index + 1}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold text-slate-900">
            <span className="sr-only">{`Part ${index + 1}: `}</span>
            {part.title || PART_KIND_LABELS[part.kind]}
          </span>
          <span className="flex items-center gap-1.5 text-xs text-slate-600">
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {[
              PART_KIND_LABELS[part.kind],
              state === 'done' && doneAt ? `Done ${dateText(doneAt)}` : '',
              state === 'done' && doneScore !== undefined
                ? `Score ${Math.round(doneScore)}%`
                : '',
              state === 'locked' ? 'Locked' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {state === 'open' && part.kind === 'link' && (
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
        )}
        {state === 'open' && activity && activityUrl && !attempts?.stuck && (
          <Button
            textCase="sentence"
            icon={<ExternalLink className="h-4 w-4" />}
            disabled={busy}
            onClick={openActivity}
            {...tourFieldAttr('learning.part-open-activity', 'learning', key)}
          >
            Open activity
          </Button>
        )}
      </div>
      {part.prompt && state !== 'locked' && (
        <p className="whitespace-pre-wrap text-sm text-slate-700">
          {part.prompt}
        </p>
      )}
      {state === 'open' && part.kind === 'reflection' && (
        <div className="flex flex-col items-end gap-2">
          <TextAreaField
            className="w-full"
            value={text}
            onChange={setText}
            label="Reflection"
            labelHidden
            rows={5}
            maxLength={MAX_REFLECTION}
            anchor={tourFieldAttr('learning.part-reflection', 'learning', key)}
          />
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
      )}
      {state === 'open' && part.kind === 'event' && (
        <form
          className="flex flex-col gap-2"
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
              {...tourFieldAttr('learning.part-event-submit', 'learning', key)}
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
      {state === 'open' && attempts?.stuck && (
        <p className="text-sm font-medium text-slate-700">
          {`You have used all ${attempts.allowed} attempts. Ask ${author || 'the module’s author'} for another attempt.`}
        </p>
      )}
      {state === 'open' &&
        activity &&
        activityUrl &&
        partNeedsWork(part) &&
        !attempts?.stuck && (
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
            <span className="text-sm text-slate-600">
              {[
                part.requirement.kind === 'score'
                  ? `Score ${part.requirement.minPercent}% or higher.`
                  : 'Submit the activity.',
                attempts && attempts.allowed > 0
                  ? `Attempt ${attempts.next} of ${attempts.allowed}.`
                  : '',
                attempts?.waitUntil
                  ? `Your next attempt opens ${whenText(attempts.waitUntil)}.`
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
            </span>
            <Button
              variant="outline"
              textCase="sentence"
              isLoading={busy}
              disabled={busy}
              onClick={() => void finish()}
              {...tourFieldAttr('learning.part-check', 'learning', key)}
            >
              Check my work
            </Button>
          </div>
        )}
      {state === 'open' && !available && (
        <p className="text-sm text-slate-600">
          This Part isn&apos;t available yet.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-brand-red-primary">
          {error}
        </p>
      )}
    </li>
  );
};

interface Props {
  module: LearningModule;
  progress: LearningProgress | undefined;
  dueAt: number | null;
  now: number;
  onClose: () => void;
}

/** One module as a staff member takes it, with its activity sessions watched. */
export const ModuleView: React.FC<Props> = (props) => {
  const { module } = props;
  const [sessions, setSessions] = useState<Map<string, PartSession>>(
    () => new Map()
  );
  const hasActivity = module.parts.some((p) =>
    SESSION_PART_KINDS.includes(p.kind)
  );
  useEffect(() => {
    if (!hasActivity) return;
    return watchPartSessions(module.id, setSessions, (err) =>
      logError('ProfessionalLearning watch activities', err, {
        moduleId: module.id,
      })
    );
  }, [module.id, hasActivity]);
  return <ModuleParts {...props} sessions={sessions} />;
};

/** The module's Parts in order, each done, open or locked (L8). */
export const ModuleParts: React.FC<
  Props & { sessions: Map<string, PartSession> }
> = ({ module, progress, dueAt, now, onClose, sessions }) => {
  const states = partStates(module.parts, progress);
  const [returnedPart] = useState(returnedPartFromUrl);
  const format = MODULE_FORMATS.find((f) => f.id === module.format)?.label;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Button
          variant="quiet"
          textCase="sentence"
          icon={<ArrowLeft className="h-4 w-4" />}
          onClick={onClose}
          {...tourAttr('learning.module-close')}
        >
          Back
        </Button>
      </div>
      <section className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-start gap-3">
          <h2 className="min-w-0 flex-1 text-lg font-bold text-slate-900">
            {module.title || 'Untitled module'}
          </h2>
          <StateBadge state={learnerState(progress, dueAt, now)} />
        </div>
        <p className="text-sm text-slate-600">
          {[
            hoursText(module.hours),
            format ?? '',
            dueAt !== null ? `Due ${dateText(dueAt)}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {module.objective && (
          <p className="whitespace-pre-wrap text-sm text-slate-700">
            {module.objective}
          </p>
        )}
      </section>
      <ol className="flex flex-col gap-3">
        {module.parts.map((part, i) => (
          <PartRow
            key={part.id}
            moduleId={module.id}
            part={part}
            index={i}
            state={states[i]}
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
          />
        ))}
      </ol>
    </div>
  );
};

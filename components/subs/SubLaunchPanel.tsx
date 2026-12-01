/**
 * The Launch control a substitute gets on a shared activity (plan §3.6, D8).
 *
 * Renders nothing unless the org switch is on and the share carries a roster,
 * so a board looks exactly as it did before this shipped everywhere the
 * feature is not turned on. Once a run starts, the panel becomes the join code
 * the substitute reads to the class, with the controls to pause or end it.
 * Monitoring it is the teacher's Results view, which the sub reaches for the
 * run they started (PR #3324).
 *
 * Sizes are container-query units because this mounts on a widget front face
 * (components/widgets/CLAUDE.md), and the join code has to carry to the back
 * of a classroom.
 */

import React, { useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { useSubLaunch } from '@/hooks/useSubLaunch';
import { useSubControl } from '@/hooks/useSubControl';
import { useSubLaunchAsTeacherSettings } from '@/hooks/useSubLaunchAsTeacherSettings';
import { useSubShareRosters } from '@/hooks/useShareContent';
import type { SubShareContentKind } from '@/types';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

interface SubLaunchPanelProps {
  kind: SubShareContentKind;
  widgetId: string;
  itemId: string | null | undefined;
  /** What the substitute is starting, for the button's own words. */
  label: string;
}

const PAD = 'min(8px, 2cqmin) min(12px, 3cqmin)';
const NOTE = 'min(11px, 3.5cqmin)';
const BODY = 'min(13px, 4cqmin)';
const ICON = 'min(16px, 4.5cqmin)';

/**
 * Pause and End for the run the substitute just started. Only a quiz has a
 * paused state, so the other kinds get End alone. Ending loses the students'
 * open session, so it takes a second press rather than being one tap away.
 */
const RunControls: React.FC<{
  kind: SubShareContentKind;
  sessionId: string;
  label: string;
}> = ({ kind, sessionId, label }) => {
  const { state, busy, error, control } = useSubControl(kind, sessionId);
  const [confirming, setConfirming] = useState(false);

  if (state === 'ended') {
    return (
      <p
        className="text-slate-600"
        style={{
          fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
          marginTop: 'min(6px, 1.5cqmin)',
        }}
      >
        Ended. Your teacher has whatever the class finished.
      </p>
    );
  }

  const act = (action: 'pause' | 'resume' | 'end') => {
    setConfirming(false);
    void control(action);
  };

  return (
    <div style={{ marginTop: 'min(6px, 1.5cqmin)' }}>
      {/* Said in words, not by colour alone: on a projector a tint is the one
          thing that does not carry. */}
      {state === 'paused' && (
        <p
          className="font-medium text-slate-700"
          style={{
            fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
            marginBottom: 'min(4px, 1cqmin)',
          }}
        >
          Paused. Students cannot answer until you start it again.
        </p>
      )}
      {error && (
        <p
          className="text-slate-700"
          style={{
            fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
            marginBottom: 'min(4px, 1cqmin)',
          }}
        >
          {error}
        </p>
      )}
      {confirming ? (
        <div
          className="flex items-center justify-center"
          style={{ gap: 'min(8px, 2cqmin)' }}
        >
          <button
            type="button"
            onClick={() => act('end')}
            {...tourAttr('sub-launch.end-confirm')}
            disabled={busy}
            className="rounded-lg bg-brand-blue-primary font-semibold text-white hover:bg-brand-blue-dark disabled:opacity-60"
            style={{
              padding: PAD,
              fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
            }}
          >
            End it now
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            {...tourAttr('sub-launch.end-cancel')}
            className="font-medium text-slate-600 underline hover:text-slate-900"
            style={{ fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))` }}
          >
            Keep going
          </button>
        </div>
      ) : (
        <div
          className="flex items-center justify-center"
          style={{ gap: 'min(8px, 2cqmin)' }}
        >
          {kind === 'quiz' && (
            <button
              type="button"
              onClick={() => act(state === 'paused' ? 'resume' : 'pause')}
              {...tourAttr('sub-launch.pause')}
              disabled={busy}
              className="rounded-lg bg-brand-blue-primary font-semibold text-white hover:bg-brand-blue-dark disabled:opacity-60"
              style={{
                padding: PAD,
                fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
              }}
            >
              {state === 'paused' ? `Start ${label} again` : 'Pause'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirming(true)}
            {...tourAttr('sub-launch.end')}
            disabled={busy}
            className="font-medium text-slate-600 underline hover:text-slate-900 disabled:opacity-60"
            style={{ fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))` }}
          >
            End {label}
          </button>
        </div>
      )}
    </div>
  );
};

export const SubLaunchPanel: React.FC<SubLaunchPanelProps> = ({
  kind,
  widgetId,
  itemId,
  label,
}) => {
  const rosters = useSubShareRosters();
  const { enabled } = useSubLaunchAsTeacherSettings();
  const { status, result, error, launch, reset } = useSubLaunch(
    kind,
    widgetId,
    itemId
  );
  const [picking, setPicking] = useState(false);

  // No switch, no item, or no class the teacher shared: there is nothing this
  // panel could legitimately start, so it stays absent rather than disabled.
  if (!enabled || !itemId || rosters.length === 0) return null;

  // A video activity has no code: students find it in their assignments, the
  // same way they would if the teacher had started it.
  if (status === 'launched' && result && !result.code) {
    return (
      <div className="text-center" style={{ padding: PAD }}>
        <p
          className="font-semibold text-slate-900"
          style={{ fontSize: `calc(${BODY} * var(--widget-text-scale, 1))` }}
        >
          Started
        </p>
        <p
          className="text-slate-600"
          style={{
            fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
            marginTop: 'min(4px, 1cqmin)',
          }}
        >
          Students find it in their assignments. Runs in the teacher&apos;s
          account.
        </p>
        <RunControls kind={kind} sessionId={result.sessionId} label={label} />
      </div>
    );
  }

  if (status === 'launched' && result) {
    return (
      <div className="text-center" style={{ padding: PAD }}>
        <p
          className="text-slate-600"
          style={{ fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))` }}
        >
          Students join with this code
        </p>
        <p
          className="font-bold tracking-widest text-slate-900 tabular-nums"
          style={{
            fontSize:
              'calc(clamp(20px, 12cqmin, 64px) * var(--widget-text-scale, 1))',
          }}
        >
          {result.code}
        </p>
        <p
          className="text-slate-600"
          style={{
            fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
            marginTop: 'min(4px, 1cqmin)',
          }}
        >
          Runs in the teacher&apos;s account.
        </p>
        <RunControls kind={kind} sessionId={result.sessionId} label={label} />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="text-center" style={{ padding: PAD }}>
        <p
          className="text-slate-700"
          style={{ fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))` }}
        >
          {error}
        </p>
        <button
          type="button"
          onClick={reset}
          {...tourAttr('sub-launch.error-back')}
          className="font-medium text-slate-600 underline hover:text-slate-900"
          style={{
            fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
            marginTop: 'min(4px, 1cqmin)',
          }}
        >
          Back
        </button>
      </div>
    );
  }

  if (status === 'launching') {
    return (
      <div
        className="flex items-center justify-center text-slate-700"
        style={{
          padding: PAD,
          gap: 'min(8px, 2cqmin)',
          fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
        }}
      >
        <Loader2
          className="animate-spin"
          style={{ width: ICON, height: ICON }}
          aria-hidden="true"
        />
        Starting {label}…
      </div>
    );
  }

  // One roster is the common case on a sub day, so it launches in one press
  // rather than making the substitute pick from a list of one.
  if (!picking) {
    return (
      <div style={{ padding: PAD }}>
        <button
          type="button"
          onClick={() =>
            rosters.length === 1
              ? void launch([rosters[0].id])
              : setPicking(true)
          }
          {...tourAttr('sub-launch.start')}
          className="flex w-full items-center justify-center rounded-lg bg-emerald-600 font-semibold text-white hover:bg-emerald-500"
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: PAD,
            fontSize: `calc(${BODY} * var(--widget-text-scale, 1))`,
          }}
        >
          <Play style={{ width: ICON, height: ICON }} aria-hidden="true" />
          {rosters.length === 1
            ? `Start ${label} with ${rosters[0].name}`
            : `Start ${label}`}
        </button>
      </div>
    );
  }

  return (
    <div style={{ padding: PAD }}>
      <p
        className="text-slate-600"
        style={{
          fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
          marginBottom: 'min(4px, 1cqmin)',
        }}
      >
        Which class?
      </p>
      <div className="flex flex-col" style={{ gap: 'min(4px, 1cqmin)' }}>
        {rosters.map((roster, rosterIndex) => (
          <button
            key={roster.id}
            type="button"
            onClick={() => void launch([roster.id])}
            {...tourFieldAttr(
              'sub-launch.class',
              'sub-launch',
              `class-${rosterIndex + 1}`
            )}
            className="rounded-lg bg-slate-100 text-left font-medium text-slate-800 hover:bg-slate-200"
            style={{
              padding: PAD,
              fontSize: `calc(${BODY} * var(--widget-text-scale, 1))`,
            }}
          >
            {roster.name}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setPicking(false)}
        {...tourAttr('sub-launch.cancel')}
        className="font-medium text-slate-600 underline hover:text-slate-900"
        style={{
          fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
          marginTop: 'min(4px, 1cqmin)',
        }}
      >
        Cancel
      </button>
    </div>
  );
};

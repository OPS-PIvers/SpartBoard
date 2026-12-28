import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { Cast, Play } from 'lucide-react';
import { useSubLaunch } from '@/hooks/useSubLaunch';
import { useSubControl, type SubRunAction } from '@/hooks/useSubControl';
import { useSubLaunchAsTeacherSettings } from '@/hooks/useSubLaunchAsTeacherSettings';
import { useSubShareRosters } from '@/hooks/useShareContent';
import type { SubShareContentKind } from '@/types';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Spinner } from '@/components/common/Spinner';

interface SubLaunchPanelProps {
  kind: SubShareContentKind;
  widgetId: string;
  itemId: string | null | undefined;
  label: string;
  live?: SubLaunchLiveOption;
}

export interface SubLaunchLiveOption {
  allowed: boolean;
  openSessionId: string | null;
  onOpen: (sessionId: string) => void;
  onEnded: (sessionId: string) => void;
}

const PAD = 'min(8px, 2cqmin) min(12px, 3cqmin)';
const NOTE = 'min(11px, 3.5cqmin)';
const BODY = 'min(13px, 4cqmin)';
const ICON = 'min(16px, 4.5cqmin)';

const RunControls: React.FC<{
  kind: SubShareContentKind;
  sessionId: string;
  label: string;
  onEnded?: () => void;
}> = ({ kind, sessionId, label, onEnded }) => {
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

  const act = (action: SubRunAction) => {
    setConfirming(false);
    void control(action).then((next) => {
      if (next === 'ended') onEnded?.();
    });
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
          <Button
            type="button"
            onClick={() => act('end')}
            {...tourAttr('sub-launch.end-confirm')}
            disabled={busy}
            textCase="sentence"
            size="sm"
            style={{
              padding: PAD,
              fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
            }}
          >
            End it now
          </Button>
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
            <Button
              type="button"
              onClick={() => act(state === 'paused' ? 'resume' : 'pause')}
              {...tourAttr('sub-launch.pause')}
              disabled={busy}
              textCase="sentence"
              size="sm"
              style={{
                padding: PAD,
                fontSize: `calc(${NOTE} * var(--widget-text-scale, 1))`,
              }}
            >
              {state === 'paused' ? `Start ${label} again` : 'Pause'}
            </Button>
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
  live: liveOption,
}) => {
  const rosters = useSubShareRosters();
  const { enabled } = useSubLaunchAsTeacherSettings();
  const { status, result, live, error, launch, reset } = useSubLaunch(
    kind,
    widgetId,
    itemId
  );
  const [picking, setPicking] = useState<'self-paced' | 'live' | null>(null);

  if (!enabled || !itemId || rosters.length === 0) return null;

  const canStartLive = liveOption?.allowed === true;

  const start = (rosterIds: string[], pacing: 'self-paced' | 'live') => {
    if (pacing === 'self-paced') {
      void launch(rosterIds);
      return;
    }
    void launch(rosterIds, { live: true }).then((started) => {
      if (started) liveOption?.onOpen(started.sessionId);
    });
  };

  const openLiveId =
    status === 'launched' && result && live
      ? result.sessionId
      : status === 'idle'
        ? (liveOption?.openSessionId ?? null)
        : null;

  if (openLiveId && liveOption) {
    return (
      <div className="text-center" style={{ padding: PAD }}>
        <Button
          type="button"
          onClick={() => liveOption.onOpen(openLiveId)}
          {...tourAttr('sub-launch.open-live')}
          textCase="sentence"
          size="sm"
          fullWidth
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: PAD,
            fontSize: `calc(${BODY} * var(--widget-text-scale, 1))`,
          }}
        >
          <Cast style={{ width: ICON, height: ICON }} aria-hidden="true" />
          Open live mode
        </Button>
        <RunControls
          kind={kind}
          sessionId={openLiveId}
          label={label}
          onEnded={() => liveOption.onEnded(openLiveId)}
        />
      </div>
    );
  }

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
        <Spinner size="ml" style={{ width: ICON, height: ICON }} />
        Starting {label}…
      </div>
    );
  }

  if (!picking) {
    return (
      <div
        className="flex flex-col"
        style={{ padding: PAD, gap: 'min(6px, 1.5cqmin)' }}
      >
        <Button
          type="button"
          onClick={() =>
            rosters.length === 1
              ? start([rosters[0].id], 'self-paced')
              : setPicking('self-paced')
          }
          {...tourAttr('sub-launch.start')}
          variant="success"
          textCase="sentence"
          size="sm"
          fullWidth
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
        </Button>
        {canStartLive && (
          <Button
            type="button"
            onClick={() =>
              rosters.length === 1
                ? start([rosters[0].id], 'live')
                : setPicking('live')
            }
            {...tourAttr('sub-launch.start-live')}
            variant="outline"
            textCase="sentence"
            size="sm"
            fullWidth
            style={{
              gap: 'min(8px, 2cqmin)',
              padding: PAD,
              fontSize: `calc(${BODY} * var(--widget-text-scale, 1))`,
            }}
          >
            <Cast style={{ width: ICON, height: ICON }} aria-hidden="true" />
            {rosters.length === 1
              ? `Start live with ${rosters[0].name}`
              : 'Start live'}
          </Button>
        )}
      </div>
    );
  }

  const pacing = picking;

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
            onClick={() => start([roster.id], pacing)}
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
        onClick={() => setPicking(null)}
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

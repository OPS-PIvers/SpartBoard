import { Modal } from '@/components/common/Modal';
import React, { useContext, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Circle, EyeOff, ShieldCheck } from 'lucide-react';
import type { GuidedLearningSet, WidgetData } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { DashboardContext } from '@/context/DashboardContextValue';
import { useStorage } from '@/hooks/useStorage';
import { useGuidedLearning } from '@/hooks/useGuidedLearning';
import { prepareImageForUpload } from '@/utils/guidedLearningMedia';
import { TourRecorder } from './TourRecorder';
import { FrameReview } from './FrameReview';
import { buildNameMatcher, type RosterPerson } from './redaction';
import { buildRecordedSet } from './buildRecordedSet';
import { draftRecordedStepText } from './draftStepText';
import type { TourRecording } from './useTourCapture';
import {
  frameSize,
  uploadFramesOnce,
  type UploadedFrame,
} from './recordingHandoff';
import { boardLayoutOf, type RecordedBoardWidget } from './recordedLayouts';
import type { UnmappedQueueEntry } from '@/components/tours/anchorQueue';
import { enqueueUnmappedAnchors } from '@/components/tours/anchorQueueStore';
import { requestEditTour } from '@/components/tours/editor/tourEditStore';
import {
  requestOpenHelpCenter,
  type TourOrigin,
} from '@/components/tours/tourState';
import { noteFiledHelpItem } from '@/components/tours/helpCenterReturn';
import { createHiddenHelpItem, type HelpAuthor } from '@/utils/helpCenterItems';
import { isSuperAdminActor } from '@/utils/superAdmin';

type BoardWidget = Pick<WidgetData, 'id' | 'type'>;

interface Boards {
  widgets: BoardWidget[];
  /** Widget layouts when recording started and when it finished. */
  startBoard: RecordedBoardWidget[];
  endBoard?: RecordedBoardWidget[];
}

type Phase =
  | { kind: 'intro' }
  | ({ kind: 'recording'; people: RosterPerson[] } & Boards)
  | ({ kind: 'review'; recording: TourRecording } & Boards);

const newId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tour-${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface RecordingSessionProps {
  onEnd: () => void;
  /** Where the recording started; a Help Center start goes back there when it ends (H13). */
  origin?: TourOrigin;
  /** A recording made in a View as student tab; review and save start here. */
  handoff?: TourRecording;
}

/** Start, record, review, upload and open in the board editor: one real-board tour recording. */
export const RecordingSession: React.FC<RecordingSessionProps> = ({
  onEnd,
  origin = 'widget',
  handoff,
}) => {
  const { t } = useTranslation();
  const { user, canAccessFeature, roleId, orgId } = useAuth();
  const canDraftText =
    canAccessFeature('gemini-functions') &&
    canAccessFeature('guided-learning-ai');
  const { showConfirm } = useDialog();
  const dashboard = useContext(DashboardContext);
  const { uploadGuidedLearningImage } = useStorage();
  const { saveBuildingSet } = useGuidedLearning(undefined);
  const [phase, setPhase] = useState<Phase>(() =>
    handoff
      ? { kind: 'review', recording: handoff, widgets: [], startBoard: [] }
      : { kind: 'intro' }
  );
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Per-frame uploads and the last built set survive a failed attempt, so Retry redoes only what failed.
  const uploaded = useRef(new Map<Blob, UploadedFrame>());
  const built = useRef<{
    frames: Blob[];
    set: GuidedLearningSet;
    queue: UnmappedQueueEntry[];
  } | null>(null);
  const queued = useRef(false);
  // A student recording has no roster to blur from, so the admin confirms the names are covered once.
  const nameCheckDone = useRef(false);
  // The Help Center item is filed once; a Retry after a later failure reuses it.
  const filed = useRef<string | null>(null);
  const [setId] = useState(newId);

  const rosters = useMemo(() => dashboard?.rosters ?? [], [dashboard?.rosters]);
  const unloaded = rosters.filter((r) => r.loadError).length;
  // Names at the start plus any class loaded since (a sub opens boards mid-recording); they never leave the matcher.
  const matcher = useMemo(
    () =>
      phase.kind === 'recording'
        ? buildNameMatcher([
            ...phase.people,
            ...rosters.flatMap((r) => r.students),
          ])
        : null,
    [phase, rosters]
  );
  const boardRef = useRef<WidgetData[]>([]);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  boardRef.current = dashboard?.activeDashboard?.widgets ?? [];
  const snapshot = () => boardLayoutOf(boardRef.current);

  // Ending without saving still takes a Help Center start back to Admin Settings.
  const cancel = () => {
    onEnd();
    if (origin === 'help-center') requestOpenHelpCenter();
  };

  // Every recording gets its Help Center item, Hidden and Unfiled (H1); a failure keeps the saved tour.
  const fileInHelpCenter = async (set: GuidedLearningSet) => {
    if (filed.current || !user) return;
    const author: HelpAuthor = {
      uid: user.uid,
      email: user.email ?? null,
      orgId: orgId ?? null,
      isSuperAdmin: isSuperAdminActor(user.email, roleId, orgId),
    };
    if (!author.isSuperAdmin && !author.orgId) {
      dashboard?.addToast(
        t('glRecorder.helpCenterNoOrg', {
          defaultValue:
            'The tour is saved, but you need an organization to add it to the Help Center.',
        }),
        'error'
      );
      return;
    }
    try {
      const item = await createHiddenHelpItem(
        set,
        author,
        origin === 'subs'
          ? { audience: 'subs' }
          : origin === 'students'
            ? { audience: 'students' }
            : {}
      );
      filed.current = item.id;
      noteFiledHelpItem(set.id, item.id);
    } catch (err) {
      console.error('[TourRecorder] Filing the Help Center item failed:', err);
      dashboard?.addToast(
        t('glRecorder.helpCenterFailed', {
          defaultValue:
            "The tour is saved, but it couldn't be added to the Help Center.",
        }),
        'error'
      );
    }
  };

  const begin = () => {
    const people = rosters.flatMap((r) => r.students);
    const board = dashboard?.activeDashboard?.widgets ?? [];
    const widgets = board.map(({ id, type }) => ({ id, type }));
    setPhase({
      kind: 'recording',
      people,
      widgets,
      startBoard: boardLayoutOf(board),
    });
  };

  // The editor opens only on a saved set; a failed save keeps the recording for Retry.
  const openAfterSave = async (
    set: GuidedLearningSet,
    queue: UnmappedQueueEntry[]
  ) => {
    setBusy(t('glRecorder.saving'));
    try {
      // A guard keeps set.updatedAt, the revision the editor then saves against.
      await saveBuildingSet(set, { expectedUpdatedAt: undefined });
      if (!queued.current && queue.length > 0) {
        queued.current = true;
        // The tour works without the queue, so a failure here never blocks the editor.
        await enqueueUnmappedAnchors(set.id, queue).catch((err: unknown) =>
          console.error('[TourRecorder] Queueing untagged clicks failed:', err)
        );
      }
      await fileInHelpCenter(set);
      onEnd();
      requestEditTour({ setId: set.id, origin });
    } catch (err) {
      console.error('[TourRecorder] Saving the recorded set failed:', err);
      setError(t('glRecorder.saveFailed'));
    } finally {
      setBusy(null);
    }
  };

  const upload = async (
    recording: TourRecording,
    { widgets, startBoard, endBoard }: Boards,
    frames: Blob[]
  ) => {
    if (!user) return;
    setError(null);
    const cached = built.current;
    if (
      cached &&
      cached.frames.length === frames.length &&
      cached.frames.every((f, i) => f === frames[i])
    ) {
      await openAfterSave(cached.set, cached.queue);
      return;
    }
    let next: GuidedLearningSet;
    let queue: UnmappedQueueEntry[];
    try {
      const results = await uploadFramesOnce(
        frames,
        uploaded.current,
        async (frame, i) => {
          const file = new File([frame], `tour-step-${i + 1}.png`, {
            type: frame.type || 'image/png',
          });
          const prepared = await prepareImageForUpload(file);
          // Recordings are district content, so they live on Storage.
          return uploadGuidedLearningImage(
            user.uid,
            prepared,
            prepared.name,
            'storage'
          );
        },
        (current, total) =>
          setBusy(t('glRecorder.uploading', { current, total }))
      );
      const sizes = await Promise.all(frames.map(frameSize));
      const recordedFrames = results.map((r, i) => ({
        url: r.url,
        ...sizes[i],
        ...(r.storagePath ? { storagePath: r.storagePath } : {}),
      }));
      if (canDraftText) setBusy(t('glRecorder.drafting'));
      const goal = title.trim();
      const drafted = canDraftText
        ? await draftRecordedStepText(
            { ...recording, frames },
            goal || undefined
          ).catch(() => [])
        : [];
      const recorded = await buildRecordedSet(recording, {
        id: setId,
        title: goal || t('glRecorder.untitled'),
        frames: recordedFrames,
        // Widgets opened mid-recording still resolve to a type.
        widgets: [...widgets, ...(dashboard?.activeDashboard?.widgets ?? [])],
        startIds: new Set(widgets.map((w) => w.id)),
        startBoard,
        endBoard,
      });
      const base = recorded.set;
      const set: GuidedLearningSet = {
        ...base,
        steps: base.steps.map((step, i) => {
          const d = drafted[i];
          if (!d || (!d.label && !d.text)) return step;
          return { ...step, label: d.label, text: d.text, aiDraft: true };
        }),
      };
      built.current = { frames, set, queue: recorded.queue };
      next = set;
      queue = recorded.queue;
    } catch (err) {
      console.error('[TourRecorder] Upload failed:', err);
      setError(t('glRecorder.uploadFailed'));
      setBusy(null);
      return;
    }
    await openAfterSave(next, queue);
  };

  if (phase.kind === 'recording') {
    const { widgets, startBoard } = phase;
    return (
      <TourRecorder
        matcher={matcher}
        snapshot={snapshot}
        onFinish={(recording) =>
          recording.frames.length > 0
            ? setPhase({
                kind: 'review',
                recording,
                widgets,
                startBoard,
                endBoard: snapshot(),
              })
            : cancel()
        }
        onDiscard={cancel}
      />
    );
  }

  if (phase.kind === 'review') {
    const { recording, ...boards } = phase;
    return (
      <FrameReview
        recording={recording}
        busy={busy}
        error={error}
        onUpload={(reviewed) => {
          if (!handoff || nameCheckDone.current) {
            void upload(reviewed, boards, reviewed.frames);
            return;
          }
          void showConfirm(t('glRecorder.reviewStudentNameCheck'), {
            title: t('glRecorder.reviewUpload'),
            confirmLabel: t('common.save'),
            cancelLabel: t('common.cancel'),
          }).then((ok) => {
            if (!ok) return;
            nameCheckDone.current = true;
            void upload(reviewed, boards, reviewed.frames);
          });
        }}
        onDiscard={() =>
          void showConfirm(t('glRecorder.reviewDiscardConfirm'), {
            title: t('glRecorder.reviewDiscard'),
            variant: 'danger',
            confirmLabel: t('glRecorder.reviewDiscard'),
          }).then((ok) => ok && cancel())
        }
      />
    );
  }

  return (
    <Modal
      isOpen
      onClose={cancel}
      dismissible={false}
      variant="bare"
      zIndex="z-tour"
      ariaLabelledby="gl-record-start-title"
      rootProps={{ 'data-tour-ignore': '' }}
      className="rounded-2xl bg-white shadow-2xl"
    >
      <form
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          begin();
        }}
      >
        <h2
          id="gl-record-start-title"
          className="text-lg font-bold text-slate-900"
        >
          {t('glRecorder.startTitle')}
        </h2>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
          {t('glRecorder.startWhat')}
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder={t('glRecorder.startWhatPlaceholder')}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal text-slate-800 placeholder:text-slate-400 focus:border-brand-blue-primary focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40"
          />
        </label>
        <ul className="flex flex-col gap-2.5 text-sm text-slate-700">
          <li className="flex gap-2">
            <EyeOff
              className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
              aria-hidden="true"
            />
            {t('glRecorder.startBlur')}
          </li>
          <li className="flex gap-2">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
              aria-hidden="true"
            />
            {t('glRecorder.startReview')}
          </li>
        </ul>
        <p className="text-sm text-slate-600">{t('glRecorder.startTip')}</p>
        {unloaded > 0 && (
          <p role="alert" className="text-sm font-semibold text-red-700">
            {t('glRecorder.startUnloaded', { count: unloaded })}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={cancel}
            className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            {t('glRecorder.cancel')}
          </button>
          <button
            type="submit"
            className="flex items-center gap-1.5 rounded-lg bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark"
          >
            <Circle className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            {t('glRecorder.startContinue')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default RecordingSession;

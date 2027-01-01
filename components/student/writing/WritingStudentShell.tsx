import { Button } from '@/components/common/Button';
import React, { useId, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CloudOff,
  Copy,
  MonitorSmartphone,
  Smartphone,
} from 'lucide-react';
import { PromptText } from '@/components/common/PromptText';
import { StimulusTabsPanel } from '@/components/quiz/StimulusTabsPanel';
import {
  StimulusRenderer,
  type StimulusReadAloud,
} from '@/components/quiz/QuizStimulusView';
import { WrittenResponseEditor } from '@/components/quiz/WrittenResponseEditor';
import type { QuizStimulus, WritingAssignmentSession } from '@/types';
import { ReadAloudControls } from '@/components/quiz/readAloud/ReadAloudToolbar';
import { highlightClass } from '@/components/quiz/readAloud/readAloudHighlight';
import type { QuizReadAloudController } from '@/components/quiz/readAloud/useQuizReadAloud';
import type { EditorDictation } from '@/utils/speechToText/types';
import type { UnsentWriting, WritingNotice } from '@/hooks/useWritingPiece';
import type { WritingPageView } from '@/utils/writingStudentView';
import { sanitizeQuizResponse } from '@/utils/security';
import { peerPlainText } from '@/utils/writingPeerText';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { PEER_STUDENT_STRINGS } from './peerReview/peerStrings';
import { StudentPageShell } from '../StudentPageShell';
import { StudentOfflineBanner } from '@/components/common/StudentOfflineBanner';
import { QuizTimeLimitClock } from '@/components/quiz/QuizTimeLimitClock';
import { useWritingTextSize } from './useWritingTextSize';
import { WritingTextSizeButtons } from './WritingTextSize';
import { PageSkeleton } from '@/components/common/PageSkeleton';

export type WritingShellSession = Pick<
  WritingAssignmentSession,
  'title' | 'prompt' | 'minWords' | 'maxWords' | 'dueAt' | 'timeLimitMinutes'
> &
  Partial<
    Pick<
      WritingAssignmentSession,
      'stimuli' | 'enforceWordLimit' | 'recordingNotice' | 'spellCheck'
    >
  >;

export interface WritingShellPiece {
  view: WritingPageView;
  editorKey: string;
  editorHtml: string;
  unsent: UnsentWriting[];
  notice: WritingNotice | null;
  busy: 'turn-in' | 'take-back' | null;
  deadlineAt?: number | null;
  timeUp?: 'sending' | 'sent' | null;
  contextMenuOff: boolean;
  onStart: () => void;
  onTurnIn: () => void;
  onTakeBack: () => void;
  onContinueHere: () => void;
  onDismissUnsent: (savedAt: number) => void;
  onUnsentCopy: (text: string) => void;
  onEditorChange: (html: string) => void;
  dictation?: EditorDictation;
  allowInsert: (text: string, via: 'paste' | 'drop' | 'drag-inside') => boolean;
  onEditorCopy: (text: string) => void;
  bindEditor: (el: HTMLElement | null) => void;
  feedback?: React.ReactNode;
}

export interface WritingShellReadAloud {
  controller: QuizReadAloudController;
  forStimulus: (s: QuizStimulus) => StimulusReadAloud | undefined;
}

export type WritingPeerTab = 'mine' | 'feedback' | 'partner';

export interface WritingShellPeer {
  tab: WritingPeerTab;
  onTab: (tab: WritingPeerTab) => void;
  feedbackCount: number;
  showFeedback: boolean;
  partnerName: string | null;
  panel: React.ReactNode;
}

const WRITING_STRINGS = {
  status: {
    none: 'Not started',
    draft: 'In progress',
    'turned-in': 'Submitted',
    returned: 'Returned',
    revising: 'Returned for revision',
  },
  start: 'Start writing',
  minutes: (m: number) => `${m} ${m === 1 ? 'minute' : 'minutes'}`,
  timedStart: (m: string) => `You have ${m} once you start.`,
  timeUpSending: "Time's up. Submitting your writing.",
  timeUpSent: "Time's up. Your writing was submitted.",
  recording: 'Your writing is recorded as you work.',
  placeholder: 'Start writing here.',
  saving: 'Saving',
  saved: 'Saved',
  savedDevice: 'Saved on this device',
  savedDeviceTitle: 'It sends when you are back online.',
  notSaved: 'Not saved',
  notSavedBody:
    "Your writing isn't saved yet. Keep this tab open, or copy your text somewhere safe.",
  notSavedNotice:
    "Your writing didn't save. Check your connection and try again.",
  takenOverTitle: 'This writing is open in another tab',
  takenOverBody: 'Keep writing there, or continue here.',
  continueHere: 'Continue here',
  unsentTitle: 'Unsent writing from this device',
  unsentWhy: {
    closed: 'This was not sent because the assignment closed.',
    moved: 'This was not sent because your writing changed somewhere else.',
    submitted: 'This was not sent because your writing was already submitted.',
    'time-up': 'This was not sent because time ran out.',
    unknown: 'This was not sent.',
  },
  unsentCopy: 'Copy anything you need.',
  copyText: 'Copy text',
  copied: 'Copied',
  dismiss: 'Dismiss',
  pasteBlocked:
    'Paste is off for this assignment. You can still move your own text.',
  turnIn: 'Submit',
  turningIn: 'Submitting',
  tooShort: (min: number, gap: number) =>
    `Write at least ${min} words to submit. ${gap} to go.`,
  tooLong: (max: number, gap: number) =>
    `Your writing is ${gap} ${gap === 1 ? 'word' : 'words'} over the ${max}-word limit. Trim it to submit.`,
  tooShortServer: (min: number) => `Write at least ${min} words to submit.`,
  tooLongServer: (max: number) =>
    `Your writing is over the ${max}-word limit. Trim it to submit.`,
  turnedIn: 'Submitted',
  takeBack: 'Take back',
  takingBack: 'Taking back',
  takeBackFeedback:
    'Your teacher has started on feedback, so this can no longer be taken back.',
  takeBackPastDue:
    'This is past its due date, so it can no longer be taken back.',
  takeBackFailed: "Couldn't take this back. Try again.",
  turnInFailed: 'Response could not be submitted. Try again.',
  tooLarge: 'This piece is too long to submit. Shorten it and try again.',
  paused: "Your class isn't open right now. Submit this when it starts again.",
  returned: 'Your teacher returned this.',
  revising: 'Your teacher returned this for revision. You can keep writing.',
  closed: 'This assignment is closed.',
  openFailed: "Couldn't open your writing.",
  tryAgain: 'Try again',
} as const;

const S = WRITING_STRINGS;

const DUE_FORMAT = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const wordLimitLabel = (min?: number, max?: number): string | null => {
  if (min && max) return `${min} to ${max} words`;
  if (min) return `At least ${min} words`;
  if (max) return `Up to ${max} words`;
  return null;
};

const noticeText = (
  n: WritingNotice,
  session: Pick<WritingAssignmentSession, 'minWords' | 'maxWords'>
): string | null => {
  switch (n) {
    case 'too-short':
      return session.minWords ? S.tooShortServer(session.minWords) : null;
    case 'too-long':
      return session.maxWords ? S.tooLongServer(session.maxWords) : null;
    case 'paste-blocked':
      return S.pasteBlocked;
    case 'not-saved':
      return S.notSavedNotice;
    case 'too-large':
      return S.tooLarge;
    case 'paused':
      return S.paused;
    case 'turn-in-failed':
      return S.turnInFailed;
    case 'closed':
      return S.closed;
    case 'take-back-feedback':
      return S.takeBackFeedback;
    case 'take-back-past-due':
      return S.takeBackPastDue;
    case 'take-back-failed':
      return S.takeBackFailed;
    default:
      return null;
  }
};

const plainOf = (html: string): string =>
  peerPlainText(html)
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const UnsentPanel: React.FC<{
  unsent: UnsentWriting;
  onCopy: (text: string) => void;
  onDismiss: () => void;
}> = ({ unsent, onCopy, onDismiss }) => {
  const [copied, setCopied] = useState(false);
  const titleId = useId();
  const copy = () => {
    const text = plainOf(unsent.html);
    onCopy(text);
    void navigator.clipboard
      ?.writeText(text)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };
  return (
    <section
      aria-labelledby={titleId}
      className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950"
    >
      <div className="flex items-start gap-3">
        <Smartphone
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <h2 id={titleId} className="text-sm font-bold">
            {S.unsentTitle}
          </h2>
          <p className="text-sm">
            {S.unsentWhy[unsent.reason ?? 'unknown']} {S.unsentCopy}
          </p>
          <div
            className="rich-text-content student-writing max-h-48 overflow-y-auto rounded-xl border border-amber-200 bg-white px-4 py-3 pb-4 text-sm text-slate-800 select-text"
            onCopy={() => onCopy(document.getSelection()?.toString() ?? '')}
            dangerouslySetInnerHTML={{
              __html: sanitizeQuizResponse(unsent.html),
            }}
          />
          <div className="flex flex-wrap gap-2">
            {/* no-tour-anchor: student page; live tours run in the teacher app */}
            <Button
              type="button"
              onClick={copy}
              variant="outline"
              textCase="sentence"
              shape="xl"
              className="min-h-[44px]"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              {copied ? S.copied : S.copyText}
            </Button>
            {/* no-tour-anchor: student page; live tours run in the teacher app */}
            <Button
              type="button"
              onClick={onDismiss}
              variant="outline"
              textCase="sentence"
              shape="xl"
              className="min-h-[44px]"
            >
              {S.dismiss}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
};

const SaveState: React.FC<{ view: WritingPageView }> = ({ view }) => {
  if (!view.saveState) return <span />;
  if (view.saveState === 'failed')
    return (
      <span
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-rose-700"
        data-testid="writing-save-state"
      >
        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        {S.notSaved}
      </span>
    );
  if (view.saveState === 'device')
    return (
      <span
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-800"
        title={S.savedDeviceTitle}
        data-testid="writing-save-state"
      >
        <CloudOff className="h-4 w-4" aria-hidden="true" />
        {S.savedDevice}
      </span>
    );
  return (
    <span
      className="text-sm text-slate-500"
      aria-live="polite"
      data-testid="writing-save-state"
    >
      {view.saveState === 'saving' ? S.saving : S.saved}
    </span>
  );
};

export const WritingStudentShell: React.FC<{
  session: WritingShellSession;
  piece?: WritingShellPiece;
  onDone: () => void;
  record?: React.ReactNode;
  liveNotice?: React.ReactNode;
  peer?: WritingShellPeer;
  readAloud?: WritingShellReadAloud;
}> = ({ session, piece, onDone, record, liveNotice, peer, readAloud }) => {
  const view: WritingPageView = piece?.view ?? {
    mode: 'not-started',
    status: null,
    editable: false,
    wordCount: 0,
    showTurnIn: false,
    turnInBlockedBy: null,
    wordGap: 0,
    showTakeBack: false,
    submitIsFinal: false,
    saveState: null,
  };
  const textSize = useWritingTextSize();
  const statusKey = view.status ?? 'none';
  const limit = wordLimitLabel(session.minWords, session.maxWords);
  const stimuli = session.stimuli ?? [];
  const notice = piece?.notice ? noticeText(piece.notice, session) : null;
  const showEditor =
    view.mode !== 'not-started' &&
    view.mode !== 'loading' &&
    !(view.mode === 'closed' && view.status === null);

  const wordMessage =
    view.turnInBlockedBy === 'too-short' && session.minWords
      ? S.tooShort(session.minWords, view.wordGap)
      : view.turnInBlockedBy === 'too-long' && session.maxWords
        ? S.tooLong(session.maxWords, view.wordGap)
        : null;

  const bindEditor = piece?.bindEditor;
  const editor = showEditor && piece && (
    <div ref={bindEditor} className="min-w-0">
      <WrittenResponseEditor
        questionKey={piece.editorKey}
        value={piece.editorHtml}
        onChange={piece.onEditorChange}
        placeholder={view.editable ? S.placeholder : undefined}
        minWords={session.minWords}
        maxWords={session.maxWords}
        enforceWordLimit={session.enforceWordLimit}
        spellCheck={session.spellCheck !== false}
        disabled={!view.editable}
        dimWhenDisabled={false}
        light
        headingsAndIndent
        allowInsert={piece.allowInsert}
        onCopyText={piece.onEditorCopy}
        blockContextMenu={piece.contextMenuOff}
        dictation={view.editable ? piece.dictation : undefined}
        minHeightPx={440}
      />
    </div>
  );

  const clockRoom =
    typeof piece?.deadlineAt !== 'number'
      ? ''
      : (session.timeLimitMinutes ?? 0) >= 60
        ? 'pr-28'
        : 'pr-24';

  return (
    <StudentPageShell onDone={onDone} doneAction="back">
      <div className="mx-auto max-w-6xl space-y-5" style={textSize.style}>
        {liveNotice}
        {typeof piece?.deadlineAt === 'number' && (
          <div className="pointer-events-none sticky top-3 z-20 mb-0! flex h-0 items-start justify-end">
            <span className="-mt-[3px] inline-flex shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
              <QuizTimeLimitClock deadline={piece.deadlineAt} />
            </span>
          </div>
        )}
        <div
          className={`flex flex-wrap items-start justify-between gap-3 ${clockRoom}`}
        >
          <div className="min-w-0 space-y-1">
            <h1 className="text-2xl font-black tracking-tight text-slate-900">
              {session.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium text-slate-600">
              {typeof session.dueAt === 'number' && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock className="h-4 w-4" aria-hidden="true" />
                  Due {DUE_FORMAT.format(session.dueAt)}
                </span>
              )}
              {limit && <span>{limit}</span>}
              {session.timeLimitMinutes ? (
                <span>{S.minutes(session.timeLimitMinutes)}</span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {record}
            <WritingTextSizeButtons {...textSize.control} />
            <span
              className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700"
              data-testid="writing-status"
            >
              {S.status[statusKey]}
            </span>
          </div>
        </div>

        {piece?.timeUp && (
          <p role="status" className="text-sm font-semibold text-slate-700">
            {piece.timeUp === 'sent' ? S.timeUpSent : S.timeUpSending}
          </p>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-800">
          {readAloud && (
            <div className="-mr-2 mb-3 flex flex-wrap items-center gap-1.5 sm:mr-0 sm:gap-2">
              <ReadAloudControls
                controller={readAloud.controller}
                reads="prompt"
              />
            </div>
          )}
          <p
            className={`-mx-2 whitespace-pre-line wrap-break-word rounded-lg px-2 text-base transition-colors ${highlightClass(
              { kind: 'question' },
              readAloud?.controller.highlightedPart
            )}`}
          >
            <PromptText text={session.prompt} />
          </p>
          {session.recordingNotice && (
            <p className="mt-3 text-xs font-medium text-slate-500">
              {S.recording}
            </p>
          )}
        </section>

        {peer && (peer.showFeedback || peer.partnerName) && (
          <SegmentedControl
            ariaLabel={PEER_STUDENT_STRINGS.tabsLabel}
            value={peer.tab}
            onChange={peer.onTab}
            options={[
              { value: 'mine', label: PEER_STUDENT_STRINGS.myWriting },
              ...(peer.showFeedback
                ? [
                    {
                      value: 'feedback' as const,
                      label: PEER_STUDENT_STRINGS.fromPartner,
                      badge:
                        peer.feedbackCount > 0 ? (
                          <span className="rounded-full bg-yellow-800 px-1.5 text-xs font-bold text-white">
                            {peer.feedbackCount}
                          </span>
                        ) : undefined,
                    },
                  ]
                : []),
              ...(peer.partnerName
                ? [
                    {
                      value: 'partner' as const,
                      label: PEER_STUDENT_STRINGS.review(peer.partnerName),
                    },
                  ]
                : []),
            ]}
          />
        )}
        {peer && peer.tab !== 'mine' && peer.panel}

        {view.mode === 'not-started' && (!peer || peer.tab === 'mine') && (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            {session.timeLimitMinutes ? (
              <p className="text-sm text-slate-600">
                {S.timedStart(S.minutes(session.timeLimitMinutes))}
              </p>
            ) : null}
            {/* no-tour-anchor: student page; live tours run in the teacher app */}
            <Button
              type="button"
              onClick={piece?.onStart}
              disabled={!piece}
              textCase="sentence"
              shape="xl"
              className="min-h-[44px]"
            >
              {S.start}
            </Button>
          </div>
        )}

        {view.mode === 'loading' && (
          <PageSkeleton
            layout="list"
            plain
            rows={3}
            toolbar={false}
            padded={false}
          />
        )}

        {piece?.notice === 'open-failed' && (
          <div className="flex flex-col items-center gap-3 py-4 text-center text-sm text-slate-700">
            <p>{S.openFailed}</p>
            {/* no-tour-anchor: student page; live tours run in the teacher app */}
            <Button
              type="button"
              onClick={piece.onStart}
              variant="outline"
              textCase="sentence"
              shape="xl"
              className="min-h-[44px]"
            >
              {S.tryAgain}
            </Button>
          </div>
        )}

        {view.mode === 'closed' && (
          <p className="text-sm font-semibold text-slate-700">{S.closed}</p>
        )}

        {view.mode === 'taken-over' && piece && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4"
          >
            <div className="flex min-w-0 items-start gap-3">
              <MonitorSmartphone
                className="mt-0.5 h-5 w-5 shrink-0 text-brand-blue-primary"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900">
                  {S.takenOverTitle}
                </p>
                <p className="text-sm text-slate-600">{S.takenOverBody}</p>
              </div>
            </div>
            {/* no-tour-anchor: student page; live tours run in the teacher app */}
            <Button
              type="button"
              onClick={piece.onContinueHere}
              textCase="sentence"
              shape="xl"
              className="min-h-[44px]"
            >
              {S.continueHere}
            </Button>
          </div>
        )}

        {piece?.unsent.map((u) => (
          <UnsentPanel
            key={u.savedAt}
            unsent={u}
            onCopy={piece.onUnsentCopy}
            onDismiss={() => piece.onDismissUnsent(u.savedAt)}
          />
        ))}

        {view.mode === 'writing' && view.status === 'revising' && (
          <p className="text-sm text-slate-700">{S.revising}</p>
        )}
        {view.mode === 'returned' && (
          <p className="text-sm text-slate-700">{S.returned}</p>
        )}
        {piece?.feedback}
        <StudentOfflineBanner hidden={view.mode !== 'writing' || !piece} />

        {showEditor && (
          <div
            className={
              peer && peer.tab !== 'mine'
                ? 'hidden'
                : stimuli.length > 0
                  ? 'flex flex-col gap-5 lg:flex-row lg:items-start'
                  : undefined
            }
          >
            {stimuli.length > 0 && (
              <div
                className={`flex max-h-[45vh] w-full shrink-0 flex-col overflow-y-auto lg:sticky lg:top-4 lg:max-h-[calc(100dvh-8rem)] lg:w-[42%] ${readAloud ? 'p-0.5' : ''}`}
              >
                <StimulusTabsPanel
                  stimuli={stimuli}
                  renderStimulus={(s) => (
                    <StimulusRenderer
                      stimulus={s}
                      light
                      fill
                      readAloud={readAloud?.forStimulus(s)}
                    />
                  )}
                />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-3">
              {editor}
              {view.saveState === 'failed' && (
                <p role="alert" className="text-sm font-semibold text-rose-700">
                  {S.notSavedBody}
                </p>
              )}
              {notice && (
                <p role="status" className="text-sm font-medium text-slate-700">
                  {notice}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SaveState view={view} />
                {view.showTurnIn && piece && (
                  <div className="flex flex-col items-end gap-1">
                    {/* no-tour-anchor: student page; live tours run in the teacher app */}
                    <Button
                      type="button"
                      onClick={piece.onTurnIn}
                      disabled={
                        view.turnInBlockedBy !== null || piece.busy !== null
                      }
                      textCase="sentence"
                      shape="xl"
                      className="min-h-[44px]"
                    >
                      {piece.busy === 'turn-in' ? S.turningIn : S.turnIn}
                    </Button>
                  </div>
                )}
                {view.mode === 'turned-in' && (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm font-semibold text-slate-700">
                      {S.turnedIn}
                    </span>
                    {view.showTakeBack && piece && (
                      // no-tour-anchor: student page; live tours run in the teacher app
                      <Button
                        type="button"
                        onClick={piece.onTakeBack}
                        disabled={piece.busy !== null}
                        variant="outline"
                        textCase="sentence"
                        shape="xl"
                        className="min-h-[44px]"
                      >
                        {piece.busy === 'take-back' ? S.takingBack : S.takeBack}
                      </Button>
                    )}
                  </div>
                )}
              </div>
              {wordMessage && (
                <p className="text-right text-sm font-medium text-rose-700">
                  {wordMessage}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </StudentPageShell>
  );
};

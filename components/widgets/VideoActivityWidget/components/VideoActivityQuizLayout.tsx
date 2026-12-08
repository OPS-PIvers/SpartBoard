// Video Activity editor panes on the Quiz editor layout (docs/plans/shipped/VA_QUIZ_ALIGNMENT.md slice 2).
import { AiActionButton } from '@/components/common/AiActionButton';
import { Button } from '@/components/common/Button';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { SectionLabel } from '@/components/common/SectionLabel';
import { SplitButton } from '@/components/common/SplitButton';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Copy,
  MousePointerClick,
  PlayCircle,
  Plus,
  StickyNote,
  Tag,
  Trash2,
} from 'lucide-react';
import type {
  QuizQuestion,
  QuizQuestionType,
  VideoActivityNote,
  VideoActivityQuestion,
} from '@/types';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { extractYouTubeId } from '@/utils/youtube';
import { questionNeedsKey } from '@/utils/quizNeedsKey';
import {
  VA_EDITOR_TYPES,
  quizUpdatesToVa,
  vaToQuizQuestion,
} from '@/utils/vaQuestionAdapter';
import { TargetPicker } from '@/components/quiz/targets/TargetPicker';
import { useStandardsFromPrompt } from '@/components/quiz/targets/useStandardsFromPrompt';
import { ChoiceOptionsEditor } from '@/components/widgets/QuizWidget/components/ChoiceOptionsEditor';
import { DraftNumberInput } from '@/components/widgets/QuizWidget/components/DraftNumberInput';
import {
  FibAnswerField,
  NeedsAnswerNotice,
  QuestionPromptField,
  QuestionTargetsField,
  QuestionTypeSelect,
} from '@/components/widgets/QuizWidget/components/QuestionFields';
import { VideoActivityPictureField } from './VideoActivityPictureField';
import {
  QUESTION_TYPES,
  questionTypeChangeUpdates,
} from '@/components/widgets/QuizWidget/components/questionFieldUpdates';
import {
  inputClass,
  labelClass,
} from '@/components/widgets/QuizWidget/components/quizEditorFieldStyles';
import { VideoActivityClipFields } from './VideoActivityClipFields';
import { Timeline, type TimelineHandle } from './Timeline';
import { type VideoActivityEditorController } from './useVideoActivityEditorState';
import {
  formatHms,
  mmSsToSeconds,
  secondsToMmSs,
} from '@/utils/videoTimestamp';

interface PaneProps {
  state: VideoActivityEditorController;
  timelineRef: React.RefObject<TimelineHandle | null>;
}

interface ContextPaneProps extends PaneProps {
  aiEnabled: boolean;
}

const VA_TYPE_LABELS: Partial<Record<QuizQuestionType, string>> = {
  'free-response': 'Short Answer',
};

const VA_ACCENT = LIBRARY_HEADER_ACCENTS['video-activity'];

/** One timeline stop, question or note, in time order. */
type Stop =
  | { kind: 'question'; item: VideoActivityQuestion }
  | { kind: 'note'; item: VideoActivityNote };

const stopsInOrder = (
  questions: readonly VideoActivityQuestion[],
  notes: readonly VideoActivityNote[]
): Stop[] =>
  [
    ...questions.map((item): Stop => ({ kind: 'question', item })),
    ...notes.map((item): Stop => ({ kind: 'note', item })),
  ].sort((a, b) => a.item.timestamp - b.item.timestamp);

// ─── Context pane ────────────────────────────────────────────────────────────

const contextPanePropsEqual = (
  prev: ContextPaneProps,
  next: ContextPaneProps
): boolean =>
  prev.aiEnabled === next.aiEnabled &&
  prev.timelineRef === next.timelineRef &&
  prev.state.youtubeUrl === next.state.youtubeUrl &&
  prev.state.clip === next.state.clip &&
  prev.state.notes === next.state.notes &&
  prev.state.questions === next.state.questions &&
  prev.state.selectedId === next.state.selectedId &&
  prev.state.error === next.state.error;

export const VideoActivityQuizContextPane = React.memo(
  function VideoActivityQuizContextPane({
    state,
    timelineRef,
    aiEnabled,
  }: ContextPaneProps) {
    const {
      youtubeUrl,
      setYoutubeUrl,
      clip,
      setClip,
      notes,
      questions,
      selectedId,
      setSelectedId,
      addQuestionAtTime,
      addNoteAtTime,
      updateNote,
      updateQuestion,
      setVideoDurationSeconds,
      applyTargets,
      setShowAiPrompt,
      setTimestampInput,
      error,
    } = state;
    const [tagAllOpen, setTagAllOpen] = useState(false);

    const videoId = youtubeUrl.trim()
      ? extractYouTubeId(youtubeUrl.trim())
      : null;
    const hasUrl = youtubeUrl.trim().length > 0;

    const questionsRef = useRef(questions);
    const notesRef = useRef(notes);
    useLayoutEffect(() => {
      questionsRef.current = questions;
      notesRef.current = notes;
    });
    // A marker opens its question or note and moves the video there.
    const handleSelect = useCallback(
      (id: string) => {
        setSelectedId(id);
        const stop =
          questionsRef.current.find((x) => x.id === id) ??
          notesRef.current.find((x) => x.id === id);
        if (stop) timelineRef.current?.seekTo(stop.timestamp);
      },
      [setSelectedId, timelineRef]
    );
    const needsAnswerIds = useMemo(
      () =>
        new Set(
          questions
            .filter((q) => questionNeedsKey(vaToQuizQuestion(q)))
            .map((q) => q.id)
        ),
      [questions]
    );

    // Without a video, "Add" puts the stop at 0:00.
    const toolbar = (seconds: number | null) => (
      <>
        {questions.length > 1 && (
          <Button
            type="button"
            onClick={() => setTagAllOpen(true)}
            {...tourAttr('video-activity.editor-bulk-tag')}
            variant="outline"
            textCase="sentence"
            size="sm"
          >
            <Tag className="w-3.5 h-3.5 text-slate-500" />
            Tag all
          </Button>
        )}
        {aiEnabled && (
          <AiActionButton
            onClick={() => setShowAiPrompt(true)}
            disabled={!hasUrl}
            anchor={tourAttr('video-activity.editor-draft-ai')}
            title={
              hasUrl
                ? 'Generate questions with AI'
                : 'Paste a YouTube URL first'
            }
          />
        )}
        <SplitButton
          label={seconds === null ? 'Add' : `Add at ${formatHms(seconds)}`}
          icon={Plus}
          accent={VA_ACCENT}
          onClick={() => addQuestionAtTime(seconds ?? 0)}
          anchor={tourAttr('video-activity.editor-add-question')}
          menuLabel="More ways to add"
          menuAnchor={tourAttr('video-activity.editor-add-menu')}
          items={[
            {
              key: 'question',
              label: 'Question',
              icon: Plus,
              onClick: () => addQuestionAtTime(seconds ?? 0),
              anchor: tourAttr('video-activity.editor-add-menu-question'),
            },
            {
              key: 'note',
              label: 'Note',
              icon: StickyNote,
              onClick: () => addNoteAtTime(seconds ?? 0),
              anchor: tourAttr('video-activity.editor-add-note'),
            },
          ]}
        />
      </>
    );

    return (
      <div className="flex flex-col h-full">
        <div className="px-5 py-3 border-b border-slate-200 space-y-2 bg-white shrink-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="relative min-w-[14rem] flex-1">
              <PlayCircle className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-red-500" />
              <input
                {...tourAttr('video-activity.editor-youtube-url')}
                type="url"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                aria-label="YouTube URL"
                className={`${inputClass} pl-9`}
              />
            </div>
            <VideoActivityClipFields clip={clip} onChange={setClip} />
          </div>
          {error && (
            <div className="p-2.5 bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-lg flex items-center gap-2 text-xs text-brand-red-dark font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 px-5 pt-4 pb-4 bg-slate-50">
          {videoId ? (
            <Timeline
              videoId={videoId}
              questions={questions}
              notes={notes}
              onSelectQuestion={handleSelect}
              onMarkerDrag={(id, seconds) => {
                setTimestampInput(id, secondsToMmSs(seconds));
                if (notesRef.current.some((n) => n.id === id))
                  updateNote(id, { timestamp: seconds });
                else updateQuestion(id, { timestamp: seconds });
              }}
              activeQuestionId={selectedId ?? undefined}
              onDurationChange={setVideoDurationSeconds}
              handleRef={timelineRef}
              needsAnswerIds={needsAnswerIds}
              renderToolbar={toolbar}
            />
          ) : (
            <div className="flex h-full flex-col gap-2">
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                {toolbar(null)}
              </div>
              <div className="flex-1 min-h-0 w-full rounded-xl border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-center text-slate-500 px-4">
                <PlayCircle className="w-8 h-8 text-red-400 mb-2" />
                <p className="text-sm font-bold text-slate-700">
                  Paste a YouTube URL above
                </p>
                <p className="text-xs">
                  The player and timeline will appear here.
                </p>
              </div>
            </div>
          )}
        </div>

        {tagAllOpen && (
          <TargetPicker
            open
            initial={[]}
            allowReplace
            title={`Tag all ${questions.length} questions`}
            onApply={(tags, mode) => {
              applyTargets(
                questions.map((q) => q.id),
                tags,
                mode
              );
              setTagAllOpen(false);
            }}
            onClose={() => setTagAllOpen(false)}
          />
        )}
      </div>
    );
  },
  contextPanePropsEqual
);

// ─── Detail pane ─────────────────────────────────────────────────────────────

const detailPanePropsEqual = (prev: PaneProps, next: PaneProps): boolean =>
  prev.timelineRef === next.timelineRef &&
  prev.state.selectedId === next.state.selectedId &&
  prev.state.questions === next.state.questions &&
  prev.state.notes === next.state.notes &&
  prev.state.selectedQuestion === next.state.selectedQuestion &&
  prev.state.selectedNote === next.state.selectedNote &&
  prev.state.selectedIndex === next.state.selectedIndex &&
  prev.state.timestampInputs === next.state.timestampInputs;

const iconButtonClass =
  'touch-target-expand relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors';

/** Previous, jump and next across every question and note, in time order. */
const StopNavRow: React.FC<{
  stops: readonly Stop[];
  currentId: string;
  goTo: (id: string) => void;
  children: React.ReactNode;
}> = ({ stops, currentId, goTo, children }) => {
  const at = stops.findIndex((x) => x.item.id === currentId);
  const prevLabel =
    stops[at - 1]?.kind === 'note' ? 'Previous note' : 'Previous question';
  const nextLabel =
    stops[at + 1]?.kind === 'note' ? 'Next note' : 'Next question';
  const optionLabel = (x: Stop, i: number) => {
    const time = secondsToMmSs(x.item.timestamp);
    if (x.kind === 'note')
      return `${i + 1}. ${time}  Note: ${x.item.text.trim() || 'Untitled note'}`;
    return `${i + 1}. ${time}  ${x.item.text.trim() || 'Untitled question'}${questionNeedsKey(vaToQuizQuestion(x.item)) ? ' (needs answer)' : ''}`;
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={at <= 0}
        onClick={() => goTo(stops[at - 1].item.id)}
        aria-label={prevLabel}
        title={prevLabel}
        {...tourAttr('video-activity.editor-question-prev')}
        className={`${iconButtonClass} shrink-0 border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed`}
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <select
        value={currentId}
        onChange={(e) => goTo(e.target.value)}
        aria-label="Jump to question"
        {...tourAttr('video-activity.editor-question-jump')}
        className={`${inputClass} min-w-0 flex-1 truncate font-semibold`}
      >
        {stops.map((x, i) => (
          <option key={x.item.id} value={x.item.id}>
            {optionLabel(x, i)}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={at < 0 || at >= stops.length - 1}
        onClick={() => goTo(stops[at + 1].item.id)}
        aria-label={nextLabel}
        title={nextLabel}
        {...tourAttr('video-activity.editor-question-next')}
        className={`${iconButtonClass} shrink-0 border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed`}
      >
        <ChevronRight className="w-4 h-4" />
      </button>
      <div className="flex shrink-0 items-center gap-2 border-l border-slate-200 pl-2">
        {children}
      </div>
    </div>
  );
};

/** "Time in video" with "Use current time", for a question or a note. */
const TimeInVideoField: React.FC<{
  id: string;
  seconds: number;
  raw: string | undefined;
  setRaw: (id: string, raw: string) => void;
  onCommit: (seconds: number) => void;
  onUseCurrentTime: () => void;
  inputAnchor: ReturnType<typeof tourAttr>;
  buttonAnchor: ReturnType<typeof tourAttr>;
}> = ({
  id,
  seconds,
  raw,
  setRaw,
  onCommit,
  onUseCurrentTime,
  inputAnchor,
  buttonAnchor,
}) => (
  <div>
    <label className={labelClass} htmlFor={`va-time-${id}`}>
      Time in video
    </label>
    <input
      id={`va-time-${id}`}
      type="text"
      value={raw ?? secondsToMmSs(seconds)}
      onChange={(e) => {
        setRaw(id, e.target.value);
        const secs = mmSsToSeconds(e.target.value);
        if (!isNaN(secs)) onCommit(secs);
      }}
      onBlur={() => setRaw(id, secondsToMmSs(seconds))}
      placeholder="01:30"
      className={`${inputClass} font-mono`}
      {...inputAnchor}
    />
    <TextLinkButton
      onClick={onUseCurrentTime}
      anchor={buttonAnchor}
      tone="brand"
      underline
      className="mt-1"
    >
      Use current time
    </TextLinkButton>
  </div>
);

export const VideoActivityQuizDetailPane = React.memo(
  function VideoActivityQuizDetailPane({ state, timelineRef }: PaneProps) {
    const {
      selectedQuestion,
      selectedIndex,
      selectedNote,
      questions,
      notes,
      updateQuestion,
      updateNote,
      deleteNote,
      timestampInputs,
      setTimestampInput,
      setSelectedId,
      deleteQuestion,
      duplicateQuestion,
    } = state;
    const [pickerOpen, setPickerOpen] = useState(false);
    const promptRef = useRef<HTMLTextAreaElement>(null);
    const promptTextRef = useRef(selectedQuestion?.text);
    // The formatted prompt box has no textarea, so fall back to the saved text.
    const readPrompt = useCallback(
      () => promptRef.current?.value ?? promptTextRef.current,
      []
    );
    const targetsRef = useRef(selectedQuestion?.targets);
    useLayoutEffect(() => {
      targetsRef.current = selectedQuestion?.targets;
      promptTextRef.current = selectedQuestion?.text;
    });
    const readTargets = useCallback(() => targetsRef.current, []);
    const promptStandards = useStandardsFromPrompt(
      updateQuestion,
      readPrompt,
      readTargets
    );

    const q = useMemo(
      () => (selectedQuestion ? vaToQuizQuestion(selectedQuestion) : null),
      [selectedQuestion]
    );
    const stops = useMemo(
      () => stopsInOrder(questions, notes),
      [questions, notes]
    );

    const goTo = (stopId: string) => {
      setSelectedId(stopId);
      const target = stops.find((x) => x.item.id === stopId);
      if (target) timelineRef.current?.seekTo(target.item.timestamp);
    };
    // After a delete, open the stop beside the one removed.
    const neighborOf = (stopId: string) => {
      const at = stops.findIndex((x) => x.item.id === stopId);
      return stops[at + 1] ?? stops[at - 1];
    };

    if (selectedNote) {
      const noteId = selectedNote.id;
      const noteIndex = notes.findIndex((n) => n.id === noteId);
      return (
        <div className="flex flex-col h-full">
          <div className="px-5 py-3 border-b border-slate-200 bg-white sticky top-0 z-10 space-y-2">
            <SectionLabel
              as="div"
              size="xs"
              tracking="wider"
              space="none"
              className="truncate"
            >
              Note {noteIndex + 1} of {notes.length}
            </SectionLabel>
            <StopNavRow stops={stops} currentId={noteId} goTo={goTo}>
              <button
                type="button"
                onClick={() => {
                  const next = neighborOf(noteId);
                  deleteNote(noteId);
                  if (next) goTo(next.item.id);
                }}
                aria-label="Delete note"
                title="Delete note"
                {...tourAttr('video-activity.editor-note-delete')}
                className={`${iconButtonClass} text-slate-400 hover:bg-red-50 hover:text-red-600`}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </StopNavRow>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
            <div>
              <label className={labelClass} htmlFor={`va-note-${noteId}`}>
                Note
              </label>
              <textarea
                id={`va-note-${noteId}`}
                value={selectedNote.text}
                onChange={(e) => updateNote(noteId, { text: e.target.value })}
                rows={5}
                placeholder="What students read here"
                className={`${inputClass} resize-y`}
                {...tourAttr('video-activity.editor-note-text')}
              />
            </div>
            <VideoActivityPictureField
              fileId={selectedNote.imageDriveFileId}
              onRemove={() =>
                updateNote(noteId, { imageDriveFileId: undefined })
              }
            />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-3">
              <TimeInVideoField
                id={noteId}
                seconds={selectedNote.timestamp}
                raw={timestampInputs[noteId]}
                setRaw={setTimestampInput}
                onCommit={(timestamp) => updateNote(noteId, { timestamp })}
                onUseCurrentTime={() => {
                  const now = timelineRef.current?.getCurrentTime();
                  if (now == null) return;
                  setTimestampInput(noteId, secondsToMmSs(now));
                  updateNote(noteId, { timestamp: now });
                }}
                inputAnchor={tourAttr('video-activity.editor-note-timestamp')}
                buttonAnchor={tourAttr(
                  'video-activity.editor-note-use-current-time'
                )}
              />
            </div>
          </div>
        </div>
      );
    }

    if (!selectedQuestion || !q) {
      return (
        <div className="flex flex-col h-full items-center justify-center text-center px-8 py-12 text-slate-500">
          <MousePointerClick className="w-10 h-10 mb-3 text-slate-400" />
          <h4 className="text-base font-bold text-slate-700 mb-1">
            {questions.length === 0 ? 'No questions yet' : 'Pick a question'}
          </h4>
          {questions.length === 0 && (
            <p className="text-sm max-w-xs">
              Add a question or draft with AI to start editing.
            </p>
          )}
        </div>
      );
    }

    const id = selectedQuestion.id;
    const apply = (updates: Partial<QuizQuestion>) => {
      const va = quizUpdatesToVa(updates);
      if (va) updateQuestion(id, va);
    };
    // Skips seconds other questions already use, as Add does.
    const setTime = (seconds: number) => {
      const used = new Set(
        questions.filter((x) => x.id !== id).map((x) => x.timestamp)
      );
      let ts = Math.max(0, seconds);
      while (used.has(ts)) ts += 1;
      setTimestampInput(id, secondsToMmSs(ts));
      updateQuestion(id, { timestamp: ts });
    };
    const typeMeta = QUESTION_TYPES.find((t) => t.value === q.type);
    const isShortAnswer = selectedQuestion.type === 'SA';

    return (
      <div className="flex flex-col h-full">
        <div className="px-5 py-3 border-b border-slate-200 bg-white sticky top-0 z-10 space-y-2">
          <div>
            <SectionLabel
              as="div"
              size="xs"
              tracking="wider"
              space="none"
              className="truncate"
            >
              Question {selectedIndex + 1} of {questions.length}
              <span className="mx-1.5">·</span>
              {VA_TYPE_LABELS[q.type] ?? typeMeta?.label ?? q.type}
            </SectionLabel>
          </div>
          <StopNavRow stops={stops} currentId={id} goTo={goTo}>
            <button
              type="button"
              onClick={() => duplicateQuestion(id)}
              aria-label="Duplicate question"
              title="Duplicate question"
              {...tourFieldAttr(
                'video-activity.editor-question-duplicate',
                'video-activity',
                String(selectedIndex + 1)
              )}
              className={`${iconButtonClass} text-slate-400 hover:bg-slate-100 hover:text-brand-blue-primary`}
            >
              <Copy className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const next = neighborOf(id);
                deleteQuestion(id);
                if (next) goTo(next.item.id);
              }}
              aria-label="Delete question"
              title="Delete question"
              {...tourFieldAttr(
                'video-activity.editor-question-delete',
                'video-activity',
                id
              )}
              className={`${iconButtonClass} text-slate-400 hover:bg-red-50 hover:text-red-600`}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </StopNavRow>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
          <QuestionPromptField
            question={q}
            onChange={apply}
            onBlur={() =>
              void promptStandards.onPromptBlur(id, q.text, q.targets)
            }
            textareaRef={promptRef}
            allowBlanks={false}
            anchor={tourAttr('video-activity.editor-question-text')}
            promptFormat
          />

          <VideoActivityPictureField
            fileId={selectedQuestion?.imageDriveFileId}
            onRemove={() => updateQuestion(id, { imageDriveFileId: undefined })}
          />

          <div className="border-y border-slate-200 py-1">
            <QuestionTargetsField
              question={q}
              onChange={(targets) => updateQuestion(id, { targets })}
              promptStandards={promptStandards}
              pickerOpen={pickerOpen}
              onPickerOpenChange={setPickerOpen}
              editAnchor={tourAttr('video-activity.editor-targets-edit')}
            />
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-3">
            <div>
              <label className={labelClass}>Type</label>
              <QuestionTypeSelect
                question={q}
                types={VA_EDITOR_TYPES}
                labels={VA_TYPE_LABELS}
                onSelect={(nextType: QuizQuestionType) => {
                  const updates = questionTypeChangeUpdates(q, nextType, {
                    mediaResponseAllowed: false,
                  });
                  if (updates) apply(updates);
                }}
                anchor={tourAttr('video-activity.editor-type-select')}
              />
            </div>
            <TimeInVideoField
              id={id}
              seconds={selectedQuestion.timestamp}
              raw={timestampInputs[id]}
              setRaw={setTimestampInput}
              onCommit={(timestamp) => updateQuestion(id, { timestamp })}
              onUseCurrentTime={() => {
                const now = timelineRef.current?.getCurrentTime();
                if (now != null) setTime(now);
              }}
              inputAnchor={tourAttr('video-activity.editor-question-timestamp')}
              buttonAnchor={tourAttr(
                'video-activity.editor-question-use-current-time'
              )}
            />
            <div>
              <label className={labelClass}>Points</label>
              <DraftNumberInput
                integer
                min={1}
                value={q.points ?? 1}
                aria-label="Points"
                onCommit={(points) => updateQuestion(id, { points })}
                anchor={tourAttr('video-activity.editor-question-points')}
              />
            </div>
          </div>

          {isShortAnswer ? null : q.type === 'MC' || q.type === 'MA' ? (
            <div className="space-y-1">
              <ChoiceOptionsEditor key={id} question={q} onChange={apply} />
              <NeedsAnswerNotice
                question={q}
                className="flex items-center gap-1 text-xxs font-bold text-amber-700"
              />
            </div>
          ) : (
            <FibAnswerField
              question={q}
              onChange={apply}
              answerAnchor={tourAttr('video-activity.editor-fib-answer')}
            />
          )}
        </div>
      </div>
    );
  },
  detailPanePropsEqual
);

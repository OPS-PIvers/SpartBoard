import { tourAttr, tourTypeAttr } from '@/config/tourAnchors';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  LibraryFolder,
  VideoActivityBehaviorSettings,
  VideoActivityData,
  VideoActivityQuestion,
} from '@/types';
import { EditorWorkspace } from '@/components/common/EditorWorkspace';
import { FolderSelectField } from '@/components/common/library/FolderSelectField';
import { videoActivityIncompleteReason } from '@/utils/activityCompleteness';
import { useAuth } from '@/context/useAuth';
import { VideoActivityAiOverlay } from './VideoActivityEditor';
import { useVideoActivityEditorState } from './useVideoActivityEditorState';
import {
  VideoActivityQuizContextPane,
  VideoActivityQuizDetailPane,
} from './VideoActivityQuizLayout';
import type { TimelineHandle } from './Timeline';
import { DEFAULT_VA_BEHAVIOR } from '@/utils/videoActivityBehavior';
import { notesEqual } from '@/utils/videoActivityClip';
import { ImportAttributionLine } from '@/components/import/ImportAttributionLine';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';

interface VideoActivityEditorModalProps {
  isOpen: boolean;
  activity: VideoActivityData | null;
  onClose: () => void;
  onSave: (
    updated: VideoActivityData,
    behavior: VideoActivityBehaviorSettings
  ) => Promise<void>;
  folders?: LibraryFolder[];
  folderId?: string | null;
  onFolderChange?: (folderId: string | null) => void;
  behavior?: VideoActivityBehaviorSettings;
  autosave?: boolean;
  startWithAi?: boolean;
  importLeftOut?: string | null;
  asPage?: { backLabel: string };
}

const arrEq = (a?: string[], b?: string[]): boolean => {
  const aa = a ?? [];
  const bb = b ?? [];
  if (aa.length !== bb.length) return false;
  for (let i = 0; i < aa.length; i++) {
    if (aa[i] !== bb[i]) return false;
  }
  return true;
};

const questionsEqual = (
  a: VideoActivityQuestion[],
  b: VideoActivityQuestion[]
): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const qa = a[i];
    const qb = b[i];
    if (
      qa.id !== qb.id ||
      qa.text !== qb.text ||
      qa.correctAnswer !== qb.correctAnswer ||
      qa.timeLimit !== qb.timeLimit ||
      qa.timestamp !== qb.timestamp ||
      qa.type !== qb.type ||
      qa.imageDriveFileId !== qb.imageDriveFileId ||
      (qa.points ?? 1) !== (qb.points ?? 1) ||
      (qa.allowPartialCredit ?? false) !== (qb.allowPartialCredit ?? false) ||
      !arrEq(qa.incorrectAnswers, qb.incorrectAnswers) ||
      !arrEq(qa.acceptableVariants, qb.acceptableVariants) ||
      (qa.optionOrder ?? []).join() !== (qb.optionOrder ?? []).join() ||
      !arrEq(
        qa.targets?.map((t) => t.id),
        qb.targets?.map((t) => t.id)
      )
    ) {
      return false;
    }
  }
  return true;
};

export const VideoActivityEditorModal: React.FC<
  VideoActivityEditorModalProps
> = ({
  isOpen,
  activity,
  onClose,
  onSave,
  autosave = true,
  folders,
  folderId,
  onFolderChange,
  behavior: behaviorSeed,
  startWithAi = false,
  importLeftOut = null,
  asPage,
}) => {
  const { canAccessFeature } = useAuth();
  const canUseAi =
    canAccessFeature('gemini-functions') &&
    canAccessFeature('video-activity-ai');
  const timelineRef = useRef<TimelineHandle>(null);

  const editorState = useVideoActivityEditorState({
    activity,
    startWithAi: startWithAi && canUseAi,
  });

  const {
    title,
    setTitle,
    youtubeUrl,
    questions,
    totalPoints,
    saving,
    setSaving,
    setError,
    originalTitle,
    originalYoutubeUrl,
    originalQuestions,
    clip,
    originalClip,
    notes,
    originalNotes,
  } = editorState;

  const [behavior, setBehavior] = useState<VideoActivityBehaviorSettings>(
    () => behaviorSeed ?? DEFAULT_VA_BEHAVIOR
  );
  const [seededActivityId, setSeededActivityId] = useState(activity?.id);
  if (seededActivityId !== activity?.id) {
    setSeededActivityId(activity?.id);
    setBehavior(behaviorSeed ?? DEFAULT_VA_BEHAVIOR);
  }

  const isDirty = useMemo(
    () =>
      title !== originalTitle ||
      youtubeUrl !== originalYoutubeUrl ||
      clip?.start !== originalClip?.start ||
      clip?.end !== originalClip?.end ||
      !notesEqual(notes, originalNotes) ||
      !(
        questions === originalQuestions ||
        questionsEqual(questions, originalQuestions)
      ),
    [
      title,
      originalTitle,
      youtubeUrl,
      originalYoutubeUrl,
      clip,
      originalClip,
      notes,
      originalNotes,
      questions,
      originalQuestions,
    ]
  );

  const incompleteNotice = useMemo(
    () =>
      videoActivityIncompleteReason({
        title,
        youtubeUrl,
        questions,
        clip,
        notes,
      }),
    [title, youtubeUrl, questions, clip, notes]
  );

  const draftToken = useMemo(
    () => [title, youtubeUrl, clip, notes, questions, behavior],
    [title, youtubeUrl, clip, notes, questions, behavior]
  );

  const persistDraft = useCallback(async () => {
    if (!activity) return;
    if (!autosave && incompleteNotice) {
      setError(incompleteNotice);
      return;
    }
    const seen = new Set<number>();
    const finalQuestions = questions.map((q) => {
      let ts = q.timestamp;
      while (seen.has(ts)) ts += 1;
      seen.add(ts);
      return ts === q.timestamp ? q : { ...q, timestamp: ts };
    });
    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          ...activity,
          title: title.trim(),
          youtubeUrl: youtubeUrl.trim(),
          clip,
          notes: notes.length > 0 ? notes : undefined,
          questions: finalQuestions,
          updatedAt: Date.now(),
        },
        behavior
      );
      if (!autosave) onClose();
    } finally {
      setSaving(false);
    }
  }, [
    activity,
    autosave,
    incompleteNotice,
    onClose,
    questions,
    title,
    youtubeUrl,
    clip,
    notes,
    behavior,
    onSave,
    setSaving,
    setError,
  ]);

  const importedFrom = activity?.importedFrom;
  const subtitle = useMemo(
    () => (
      <>
        <span>
          {questions.length} {questions.length === 1 ? 'question' : 'questions'}{' '}
          • {totalPoints} {totalPoints === 1 ? 'point' : 'points'}
        </span>
        {importedFrom && <ImportAttributionLine attribution={importedFrom} />}
        {importLeftOut && (
          <span className="text-amber-700">{importLeftOut}</span>
        )}
      </>
    ),
    [questions.length, totalPoints, importedFrom, importLeftOut]
  );
  const headerExtras = useMemo(
    () =>
      folders && onFolderChange ? (
        <FolderSelectField
          variant="header"
          folders={folders}
          value={folderId ?? null}
          onChange={onFolderChange}
          anchor={tourAttr('video-activity.editor-folder')}
        />
      ) : null,
    [folders, folderId, onFolderChange]
  );
  if (!activity) return null;

  return (
    <EditorWorkspace
      headerAccent={LIBRARY_HEADER_ACCENTS['video-activity']}
      tourScope="video-activity"
      saveAnchor={tourTypeAttr('editor.save', 'video-activity')}
      key={activity.id}
      isOpen={isOpen}
      asPage={asPage}
      title={title}
      onTitleChange={setTitle}
      titlePlaceholder="Activity title"
      headerExtras={headerExtras}
      subtitle={subtitle}
      isDirty={isDirty}
      isSaving={saving}
      onSave={persistDraft}
      autosave={autosave ? { draftToken, resetKey: activity?.id } : undefined}
      incompleteNotice={incompleteNotice}
      onClose={onClose}
      saveLabel="Save Activity"
      contextRatio={56}
      contextPaneClassName="bg-slate-50 border-r border-slate-200 overflow-hidden!"
      contextPane={
        <div className="flex flex-col h-full">
          <VideoActivityQuizContextPane
            state={editorState}
            timelineRef={timelineRef}
            aiEnabled={canUseAi}
          />
        </div>
      }
      detailPane={
        <VideoActivityQuizDetailPane
          state={editorState}
          timelineRef={timelineRef}
        />
      }
      overlay={<VideoActivityAiOverlay state={editorState} />}
    />
  );
};

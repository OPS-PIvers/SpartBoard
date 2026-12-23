import { createElement, useEffect } from 'react';
import { isWhiteboardRecording } from '@/config/quizRecordingDefaults';
import { studentRecordingFor } from '@/utils/quizWhiteboardSession';
import { onDemandComponent } from '@/utils/onDemandComponent';
import { CaptureLoading, LoadFailed } from './studentPartFallbacks';

const whiteboardCapture = onDemandComponent(
  () =>
    import('./recording/WhiteboardResponseCapture').then(
      (m) => m.WhiteboardResponseCapture
    ),
  {
    loading: createElement(CaptureLoading),
    failed: createElement(LoadFailed, {
      messageKey: 'quizStudent.join.loadFailed',
    }),
  }
);

export const WhiteboardResponseCapture = whiteboardCapture.Component;

const playbackCard = onDemandComponent(
  () =>
    import('./recording/ResponsePlaybackCard').then(
      (m) => m.ResponsePlaybackCard
    ),
  {
    loading: null,
    failed: createElement(LoadFailed, {
      messageKey: 'quizMediaResponse.playback.error',
    }),
  }
);

const annotatedView = onDemandComponent(
  () =>
    import('@/components/widgets/QuizWidget/components/AnnotatedResponseView').then(
      (m) => m.AnnotatedResponseView
    ),
  {
    loading: null,
    failed: createElement(LoadFailed, {
      messageKey: 'quizStudent.join.loadFailed',
    }),
  }
);

export const ResponsePlaybackCard = playbackCard.Component;
export const AnnotatedResponseView = annotatedView.Component;

export const preloadStudentParts = () =>
  Promise.all([
    whiteboardCapture.preload(),
    playbackCard.preload(),
    annotatedView.preload(),
  ]);

type WhiteboardSession = Parameters<typeof studentRecordingFor>[1] & {
  publicQuestions?: Parameters<typeof studentRecordingFor>[0][];
};

export const usePreloadWhiteboardCapture = (
  session: WhiteboardSession | null | undefined
): void => {
  const needed = !!session?.publicQuestions?.some((question) =>
    isWhiteboardRecording(studentRecordingFor(question, session))
  );
  useEffect(() => {
    if (needed) void whiteboardCapture.preload();
  }, [needed]);
};

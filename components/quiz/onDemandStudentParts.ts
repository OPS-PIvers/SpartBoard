import { createElement, useEffect, type ComponentProps } from 'react';
import { isWhiteboardRecording } from '@/config/quizRecordingDefaults';
import { studentRecordingFor } from '@/utils/quizWhiteboardSession';
import { onDemandComponent } from '@/utils/onDemandComponent';
import {
  selectPlaybackTake,
  selectWhiteboardTake,
} from '@/utils/responseArtifacts';
import type { ResponsePlaybackCardProps } from './recording/ResponsePlaybackCard';
import {
  CaptureLoading,
  LoadFailed,
  PlainResponse,
} from './studentPartFallbacks';

const whiteboardCapture = onDemandComponent(
  () =>
    import('./recording/WhiteboardResponseCapture').then(
      (m) => m.WhiteboardResponseCapture
    ),
  {
    loading: () => createElement(CaptureLoading),
    failed: (_props, onRetry) =>
      createElement(LoadFailed, {
        messageKey: 'quizMediaResponse.whiteboardPlayback.error',
        onRetry,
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
    loading: () => null,
    failed: (props, onRetry) =>
      createElement(LoadFailed, {
        messageKey: whiteboardTakeOf(props)
          ? 'quizMediaResponse.whiteboardPlayback.error'
          : 'quizMediaResponse.playback.error',
        onRetry,
      }),
  }
);

type PlaybackProps = ComponentProps<typeof playbackCard.Component>;

function whiteboardTakeOf(props: ResponsePlaybackCardProps) {
  return selectWhiteboardTake(
    props.answers,
    props.questionId,
    'primary',
    props.gradedTakeIndex,
    props.artifactArchive
  );
}

export const ResponsePlaybackCard = (props: PlaybackProps) => {
  const shown = whiteboardTakeOf(props)
    ? props.whiteboardEnabled
    : selectPlaybackTake(
        props.answers,
        props.questionId,
        'primary',
        props.gradedTakeIndex,
        props.artifactArchive
      );
  return shown ? createElement(playbackCard.Component, props) : null;
};

const annotatedView = onDemandComponent(
  () =>
    import('@/components/widgets/QuizWidget/components/AnnotatedResponseView').then(
      (m) => m.AnnotatedResponseView
    ),
  {
    loading: (props) => createElement(PlainResponse, props),
    failed: (props) => createElement(PlainResponse, props),
  }
);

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

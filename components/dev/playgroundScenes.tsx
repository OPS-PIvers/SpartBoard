// The Playground's widget views on sample data, borrowed from the /*-dev fixture pages.

import React, { lazy } from 'react';
import type { WidgetType } from '@/types';
import { AutoClick, type AutoClickStep } from './playgroundAutoClick';

type Loader = () => Promise<{ default: React.ComponentType }>;
type Module = Record<string, unknown>;

const pick =
  <M extends Module>(
    load: () => Promise<M>,
    render: (m: M) => React.ReactElement
  ): Loader =>
  () =>
    load().then((m) => ({ default: () => render(m) }));

const library = () => import('./LibraryManagersDevHarness');
type LibraryViewName = Exclude<
  keyof Awaited<ReturnType<typeof library>>,
  'LibraryManagersDevHarness'
>;
const session = () => import('./SessionViewsDevHarness');
const gl = () => import('./GlViewsDevHarness');
const va = () => import('./playgroundVaScenes');
const gls = () => import('./playgroundGlScenes');
const quiz = () => import('./playgroundQuizScenes');
const walls = () => import('./PlaygroundWallScenes');
const writing = () => import('./PlaygroundWritingScenes');
const peer = () => import('./WritingPeerDevHarness');
const wallLayout = (wallId: string | null): Loader =>
  pick(walls, (m) => <m.WallOnBoard wallId={wallId} />);
const flashcards = () => import('./FlashcardViewsDev');
const miniApp = () => import('./MiniAppViewsDev');

type Preview = { default: { render: React.FC } };

/** A dialog over the widget's library, as a teacher meets it on the board. */
const overLibrary = (back: React.FC, load: () => Promise<Preview>): Loader =>
  pick(load, (m) => {
    const Back = back;
    const Dialog = m.default.render;
    return (
      <>
        <Back />
        {/* The preview's own Open button stays out of the picture; its dialog is portaled. */}
        <div hidden>
          <Dialog />
        </div>
      </>
    );
  });

const libraryOver = (
  name: LibraryViewName,
  load: () => Promise<Preview>
): Loader => {
  const Back = lazy(() => library().then((m) => ({ default: m[name] })));
  return overLibrary(Back, load);
};

const fromLibrary = (name: LibraryViewName): Loader =>
  pick(library, (m) => {
    const View = m[name];
    return <View />;
  });

const fromSession = (view: string, state: string): Loader =>
  pick(session, (m) => (
    <m.SessionView
      view={view as React.ComponentProps<typeof m.SessionView>['view']}
      state={state as React.ComponentProps<typeof m.SessionView>['state']}
      showNames
    />
  ));

/** A scene opened a click or two deep, such as a monitor with a status group open. */
const opened =
  (load: Loader, steps: readonly AutoClickStep[]): Loader =>
  () =>
    load().then(({ default: Scene }) => ({
      default: () => (
        <>
          <Scene />
          <AutoClick steps={steps} />
        </>
      ),
    }));

const IN_PROGRESS: readonly AutoClickStep[] = [
  { selector: 'button[aria-expanded="false"]', text: 'In progress' },
];

const SCENES: Record<string, Loader> = {
  'quiz:library': fromLibrary('QuizView'),
  'quiz:banks': pick(library, (m) => <m.QuizView initialTab="banks" />),
  'quiz:assigned': fromLibrary('QuizAssignedView'),
  'quiz:monitor': opened(fromSession('quiz-monitor', 'live'), IN_PROGRESS),
  'quiz:monitor-classes': fromSession('quiz-monitor', 'assignment-page'),
  'quiz:present': fromSession('quiz-present', 'live'),
  'quiz:results': fromSession('quiz-results', 'populated'),
  'quiz:results-written': fromSession('quiz-results', 'ungraded-written'),
  'quiz:grader': fromSession('media-grading', 'typed'),
  'quiz:editor': fromSession('quiz-editor', 'qe-ungated'),
  'quiz:assign': libraryOver(
    'QuizView',
    () => import('../common/library/assignStepper/QuizClassChecklist.dev')
  ),
  'quiz:import': libraryOver('QuizView', () =>
    import('./QuizVersionImportDevHarness').then((m) => ({
      default: { render: m.QuizImportScene },
    }))
  ),
  'quiz:preview': pick(quiz, (m) => <m.QuizPreviewScene />),
  'quiz:shared': pick(quiz, (m) => <m.QuizSharedScene />),
  'quiz:student': fromSession('quiz-student', 'sq-timed'),

  'video-activity:library': fromLibrary('VideoActivityView'),
  'video-activity:assigned': fromLibrary('VideoActivityAssignedView'),
  'video-activity:monitor': pick(va, (m) => <m.VaMonitorScene />),
  'video-activity:monitor-classes': pick(va, (m) => (
    <m.VaMonitorScene classes />
  )),
  'video-activity:present': pick(va, (m) => <m.VaPresentScene />),
  'video-activity:results': pick(va, (m) => <m.VaResultsScene />),
  'video-activity:results-written': pick(va, (m) => (
    <m.VaResultsScene written />
  )),
  'video-activity:settings': pick(va, (m) => <m.VaSettingsScene />),
  'video-activity:create': pick(va, (m) => <m.VaCreateScene />),
  'video-activity:shared': pick(va, (m) => <m.VaSharedScene />),
  'video-activity:editor': libraryOver(
    'VideoActivityView',
    () => import('../common/library/assignStepper/VideoActivityEditor.dev')
  ),
  'video-activity:assign': libraryOver(
    'VideoActivityView',
    () => import('../common/library/assignStepper/VideoAssignStepper.dev')
  ),
  'video-activity:student': fromSession('va-student', 'vs-today'),

  'writing:library': pick(writing, (m) => <m.WritingLibraryScene />),
  'writing:editor': pick(writing, (m) => <m.WritingEditorScene />),
  'writing:assigned': fromLibrary('WritingAssignedView'),
  'writing:monitor': pick(
    () => import('./WritingMonitorDev'),
    (m) => <m.WritingMonitorScene />
  ),
  'writing:results': pick(
    () => import('./WritingGraderDevHarness'),
    (m) => <m.WritingGraderDevHarness view="results" fill />
  ),
  'writing:grader': pick(
    () => import('./WritingGraderDevHarness'),
    (m) => <m.WritingGraderDevHarness view="grader" fill />
  ),
  'writing:assign': libraryOver(
    'WritingAssignedView',
    () => import('../common/library/assignStepper/WritingClassTimes.dev')
  ),
  'writing:student': pick(
    () => import('./WritingDevHarness'),
    (m) => <m.StudentPageDev showBar={false} />
  ),
  'writing:feedback': pick(
    () => import('./WritingGraderDevHarness'),
    (m) => <m.WritingGraderDevHarness view="student" fill />
  ),
  'writing:peer-setup': pick(
    () =>
      Promise.all([import('./WritingMonitorDev'), peer()]).then(
        ([monitor, setup]) => ({ monitor, setup })
      ),
    ({ monitor, setup }) => (
      <>
        <monitor.WritingMonitorScene />
        <setup.PeerPairingPreview />
      </>
    )
  ),
  'writing:peer-review': pick(peer, (m) => <m.StudentView start="partner" />),
  'writing:peer-feedback': pick(peer, (m) => (
    <m.StudentView start="feedback" />
  )),

  'flashcards:library': fromLibrary('FlashcardsView'),
  'flashcards:assigned': fromLibrary('FlashcardsAssignedView'),
  'flashcards:monitor': pick(flashcards, (m) => <m.FlashcardMonitorScene />),
  'flashcards:monitor-study': pick(flashcards, (m) => (
    <m.FlashcardStudyMonitorScene />
  )),
  'flashcards:present': pick(flashcards, (m) => <m.FlashcardPresentScene />),
  'flashcards:results': pick(flashcards, (m) => <m.FlashcardResultsScene />),
  'flashcards:editor': libraryOver(
    'FlashcardsView',
    () => import('../common/library/assignStepper/FlashcardSetEditor.dev')
  ),
  'flashcards:assign': libraryOver(
    'FlashcardsView',
    () => import('../common/library/assignStepper/FlashcardAssign.dev')
  ),
  'flashcards:student': pick(flashcards, (m) => <m.FlashcardStudentScene />),
  'flashcards:student-check': pick(flashcards, (m) => (
    <m.FlashcardStudentCheckScene />
  )),
  'flashcards:student-results': pick(flashcards, (m) => (
    <m.FlashcardStudentResultsScene />
  )),

  'miniApp:library': fromLibrary('MiniAppView'),
  'miniApp:assigned': fromLibrary('MiniAppAssignedView'),
  'miniApp:monitor': pick(miniApp, (m) => <m.MiniAppMonitorScene />),
  'miniApp:editor': libraryOver(
    'MiniAppView',
    () => import('../common/library/assignStepper/MiniAppEditor.dev')
  ),
  'miniApp:assign': libraryOver(
    'MiniAppView',
    () => import('../common/library/assignStepper/MiniAppAssign.dev')
  ),
  'miniApp:results': pick(miniApp, (m) => <m.MiniAppResultsScene />),
  'miniApp:try': libraryOver('MiniAppView', miniApp),
  'miniApp:student': pick(miniApp, (m) => <m.MiniAppStudentScene />),
  'miniApp:student-results': pick(miniApp, (m) => (
    <m.MiniAppStudentResultsScene />
  )),

  'guided-learning:library': fromLibrary('GuidedLearningView'),
  'guided-learning:assigned': fromLibrary('GuidedLearningAssignedView'),
  'guided-learning:monitor': pick(gls, (m) => <m.GlResultsScene />),
  'guided-learning:results': pick(gls, (m) => <m.GlResultsScene questions />),
  'guided-learning:create': pick(gls, (m) => <m.GlCreateScene />),
  'guided-learning:import': libraryOver('GuidedLearningView', () =>
    gls().then((m) => ({ default: { render: m.GlImportScene } }))
  ),
  'guided-learning:editor': pick(gls, (m) => <m.GlStudioScene />),
  'guided-learning:record': pick(gl, (m) => <m.FrameReviewView />),
  'guided-learning:assign': libraryOver(
    'GuidedLearningView',
    () => import('../common/library/assignStepper/GuidedLearningAssign.dev')
  ),
  'guided-learning:shared': pick(gls, (m) => <m.GlSharedScene />),
  'guided-learning:student': pick(gls, (m) => <m.GlPlayerScene />),
  'guided-learning:question': pick(gls, (m) => <m.GlQuestionScene />),

  'activity-wall:library': wallLayout(null),
  'activity-wall:editor': pick(walls, (m) => <m.WallEditorScene />),
  'activity-wall:share': pick(walls, (m) => <m.WallShareScene />),
  'activity-wall:moderation': pick(walls, (m) => <m.WallModerationScene />),
  'activity-wall:columns': wallLayout('wall-columns'),
  'activity-wall:timeline': wallLayout('wall-timeline'),
  'activity-wall:table': wallLayout('wall-table'),
  'activity-wall:word-cloud': wallLayout('wall-wordcloud'),
  'activity-wall:map': wallLayout('wall-map'),
  'activity-wall:gallery': pick(walls, (m) => <m.WallGalleryScene />),
  'activity-wall:student': pick(walls, (m) => <m.WallStudentScene />),
  'activity-wall:composer': pick(walls, (m) => <m.WallStudentScene composer />),
  'review:library': fromLibrary('ReviewView'),
};

const cache = new Map<string, React.LazyExoticComponent<React.ComponentType>>();

/** The lazy component for one widget view, or null when it has none. */
export const sceneFor = (
  type: WidgetType,
  viewId: string
): React.LazyExoticComponent<React.ComponentType> | null => {
  const key = `${type}:${viewId}`;
  const load = SCENES[key];
  if (!load) return null;
  let scene = cache.get(key);
  if (!scene) {
    scene = lazy(load);
    cache.set(key, scene);
  }
  return scene;
};

/** Every widget view that has a scene, for the registry test. */
export const SCENE_KEYS: readonly string[] = Object.keys(SCENES);

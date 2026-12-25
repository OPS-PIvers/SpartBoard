import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { subShareContentId } from '@/utils/subShareContent';
import { resolveQuizAssignContent } from '@/utils/quizAssignBankDraw';
import type { BankContent } from '@/utils/questionBanks';
import { subShareQuizTranslations } from '@/utils/subShareQuizTranslations';
import { sessionSectionsFor } from '@/utils/quizSections';
import { RUNS_COLLECTION, runIdFor } from '@/utils/projectRunWrites';
import { normalizeActivityWallLibraryEntry } from '@/utils/activityWallNormalize';
import { normalizeGuidedLearningSet } from '@/components/widgets/GuidedLearning/utils/setMigration';
import type {
  ActivityWallConfig,
  CalendarConfig,
  CalendarEvent,
  CustomWidgetConfig,
  CustomWidgetDoc,
  Dashboard,
  DrawableObject,
  DrawingPage,
  FlashcardSet,
  FlashcardsConfig,
  GuidedLearningConfig,
  GuidedLearningSet,
  GuidedLearningSetMetadata,
  GuidedLearningStep,
  NotebookItem,
  ProjectGroup,
  ProjectRun,
  ProjectsConfig,
  QuizConfig,
  QuizData,
  QuizMetadata,
  QuizTranslation,
  SmartNotebookConfig,
  SubShareActivityWallPayload,
  SubShareActivityWallView,
  SubShareCalendarPayload,
  SubShareContentDoc,
  SubShareContentKind,
  SubShareCustomWidgetPayload,
  SubShareDrawingPayload,
  SubShareFlashcardPayload,
  SubShareFlashcardSetView,
  SubShareGuidedLearningPayload,
  SubShareGuidedLearningStep,
  SubShareGuidedLearningView,
  SubShareNotebookPayload,
  SubShareProjectGroupView,
  SubShareProjectPayload,
  SubShareQuizPayload,
  SubShareQuizView,
  SubShareVideoActivityPayload,
  SubShareVideoActivityView,
  VideoActivityConfig,
  VideoActivityData,
  VideoActivityMetadata,
  WidgetData,
} from '@/types';
import { videoActivityPlayback } from '@/utils/videoActivityClip';

export interface SubShareBundleItem {
  id: string;
  doc: SubShareContentDoc;
}

export interface SubShareBundleFailure {
  kind: SubShareContentKind;
  itemId: string;
  label: string;
}

export interface SubShareBundle {
  items: SubShareBundleItem[];
  keys: SubShareBundleItem[];
  failures: SubShareBundleFailure[];
}

export interface SubShareBundleServices {
  readCalendar?: (
    calendarId: string,
    timeMin: string,
    timeMax: string
  ) => Promise<CalendarEvent[]>;
  loadQuiz?: (driveFileId: string) => Promise<QuizData>;
  loadBankContentsForQuiz?: (
    quiz: Pick<QuizData, 'bankSlots'>
  ) => Promise<Map<string, BankContent>>;
  saveDriveSnapshot?: (quiz: QuizData) => Promise<string>;
  loadTranslation?: (fileId: string) => Promise<QuizTranslation>;
  loadVideoActivity?: (driveFileId: string) => Promise<VideoActivityData>;
  loadGuidedLearningSet?: (driveFileId: string) => Promise<GuidedLearningSet>;
}

interface DrawingConfig {
  pages?: DrawingPage[];
  subcollectionMigrated?: boolean;
}

function migratedDrawings(board: Dashboard): WidgetData[] {
  return (board.widgets ?? []).filter((w) => {
    if (w.type !== 'drawing') return false;
    return (
      (w.config as DrawingConfig | undefined)?.subcollectionMigrated === true
    );
  });
}

async function bundleDrawing(
  hostUid: string,
  board: Dashboard,
  widget: WidgetData
): Promise<SubShareDrawingPayload> {
  const pages = (widget.config as DrawingConfig | undefined)?.pages ?? [];
  const bundled: SubShareDrawingPayload['pages'] = [];
  for (const page of pages) {
    const snap = await getDocs(
      collection(
        db,
        'users',
        hostUid,
        'dashboards',
        board.id,
        'drawings',
        widget.id,
        'pages',
        page.id,
        'objects'
      )
    );
    const objects = snap.docs
      .map((d) => d.data() as DrawableObject)
      .sort((a, b) => a.z - b.z);
    bundled.push({ pageId: page.id, objects });
  }
  return { pages: bundled };
}

function openNotebookIds(board: Dashboard): string[] {
  const ids: string[] = [];
  for (const widget of board.widgets ?? []) {
    if (widget.type !== 'smartNotebook') continue;
    const id = (widget.config as SmartNotebookConfig | undefined)
      ?.activeNotebookId;
    if (id) ids.push(id);
  }
  return ids;
}

async function bundleNotebook(
  hostUid: string,
  notebookId: string
): Promise<SubShareNotebookPayload> {
  const snap = await getDoc(doc(db, 'users', hostUid, 'notebooks', notebookId));
  if (!snap.exists()) throw new Error('notebook not found');
  const data = snap.data();
  const notebook: NotebookItem = {
    id: snap.id,
    title: (data.title as string) ?? 'Untitled',
    pageUrls: (data.pageUrls as string[]) ?? [],
    pagePaths: (data.pagePaths as string[]) ?? [],
    assetUrls: (data.assetUrls as string[]) ?? [],
    createdAt: (data.createdAt as number) ?? 0,
    sections: data.sections as NotebookItem['sections'],
    objectLinks: data.objectLinks as NotebookItem['objectLinks'],
    hiddenPages: data.hiddenPages as number[] | undefined,
  };
  return { notebook };
}

function customWidgetIds(board: Dashboard): string[] {
  const ids: string[] = [];
  for (const widget of board.widgets ?? []) {
    if (widget.type !== 'custom-widget') continue;
    const id = (widget.config as CustomWidgetConfig | undefined)
      ?.customWidgetId;
    if (id) ids.push(id);
  }
  return ids;
}

async function bundleCustomWidget(
  id: string
): Promise<SubShareCustomWidgetPayload> {
  const snap = await getDoc(doc(db, 'custom_widgets', id));
  if (!snap.exists()) throw new Error('custom widget not found');
  const data = snap.data();
  return {
    doc: {
      id: snap.id,
      title: (data.title as string) ?? 'Custom Widget',
      mode: (data.mode as CustomWidgetDoc['mode']) ?? 'block',
      updatedAt: (data.updatedAt as number) ?? 0,
      gridDefinition: data.gridDefinition as CustomWidgetDoc['gridDefinition'],
      codeContent: data.codeContent as string | undefined,
    },
  };
}

function openProjectIds(board: Dashboard): string[] {
  const ids: string[] = [];
  for (const widget of board.widgets ?? []) {
    if (widget.type !== 'projects') continue;
    const id = (widget.config as ProjectsConfig | undefined)?.projectId;
    if (id) ids.push(id);
  }
  return ids;
}

async function bundleProject(
  hostUid: string,
  projectId: string
): Promise<SubShareProjectPayload> {
  const runId = runIdFor(hostUid, projectId);
  const snap = await getDoc(doc(db, RUNS_COLLECTION, runId));
  if (!snap.exists()) throw new Error('project run not started');
  const groupSnap = await getDocs(
    collection(db, RUNS_COLLECTION, runId, 'groups')
  );
  return projectShareView(
    { ...(snap.data() as Partial<ProjectRun>), id: snap.id },
    projectId,
    groupSnap.docs.map(
      (groupDoc) => ({ ...groupDoc.data(), id: groupDoc.id }) as ProjectGroup
    )
  );
}

export function projectShareView(
  run: Partial<ProjectRun> & { id: string },
  projectId: string,
  groups: ProjectGroup[]
): SubShareProjectPayload {
  return {
    run: {
      id: run.id,
      projectId: run.projectId ?? projectId,
      title: run.title ?? 'Project',
      steps: run.steps ?? [],
      ...(run.classNames && typeof run.classNames === 'object'
        ? { classNames: run.classNames }
        : {}),
    },
    groups: groups.map((group): SubShareProjectGroupView => ({
      id: group.id,
      name: group.name ?? 'Group',
      classId: group.classId ?? '',
      order: group.order ?? 0,
      stepStates: group.stepStates ?? {},
      ...(typeof group.color === 'string' ? { color: group.color } : {}),
    })),
  };
}

function openActivityWallIds(board: Dashboard): string[] {
  const ids: string[] = [];
  for (const widget of board.widgets ?? []) {
    if (widget.type !== 'activity-wall') continue;
    const id = (widget.config as ActivityWallConfig | undefined)
      ?.activeActivityId;
    if (id) ids.push(id);
  }
  return ids;
}

async function bundleActivityWall(
  hostUid: string,
  activityId: string
): Promise<SubShareActivityWallPayload> {
  const snap = await getDoc(
    doc(db, 'users', hostUid, 'activity_wall_activities', activityId)
  );
  if (!snap.exists()) throw new Error('activity wall not found');
  const data = normalizeActivityWallLibraryEntry(snap.id, snap.data());
  const entry: SubShareActivityWallView = {
    id: data.id,
    title: data.title,
    prompt: data.prompt,
    mode: data.mode,
    moderationEnabled: data.moderationEnabled,
    identificationMode: data.identificationMode,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    layout: data.layout,
    sections: data.sections,
    tableRows: data.tableRows,
    tableCols: data.tableCols,
    mapCenter: data.mapCenter,
    allowedTypes: data.allowedTypes,
    appearance: data.appearance,
    allowGuests: data.allowGuests,
    showNames: data.showNames,
    maxPostsPerStudent: data.maxPostsPerStudent,
    allowStudentEdit: data.allowStudentEdit,
    allowStudentDelete: data.allowStudentDelete,
    acceptingResponses: data.acceptingResponses,
    studentsCanSeePosts: data.studentsCanSeePosts,
    allowLikes: data.allowLikes,
    allowComments: data.allowComments,
    allowCommentResponses: data.allowCommentResponses,
  };
  return { entry, hostUid };
}

const personalIdsOf = (w: WidgetData): string[] => {
  if (w.type !== 'calendar') return [];
  const ids = (w.config as CalendarConfig | undefined)?.personalCalendarIds;
  return Array.isArray(ids) ? ids.filter((i) => typeof i === 'string') : [];
};

function personalCalendarWidgets(board: Dashboard): WidgetData[] {
  return (board.widgets ?? []).filter((w) => personalIdsOf(w).length > 0);
}

export function subSharePersonalCalendarIds(boards: Dashboard[]): string[] {
  return [
    ...new Set(
      boards.flatMap((b) => personalCalendarWidgets(b).flatMap(personalIdsOf))
    ),
  ];
}

export function keepApprovedCalendars(
  board: Dashboard,
  approved: readonly string[] | undefined
): Dashboard {
  if (!approved || personalCalendarWidgets(board).length === 0) return board;
  return {
    ...board,
    widgets: board.widgets.map((w) =>
      personalIdsOf(w).length === 0
        ? w
        : {
            ...w,
            config: {
              ...(w.config as CalendarConfig),
              personalCalendarIds: personalIdsOf(w).filter((id) =>
                approved.includes(id)
              ),
            },
          }
    ),
  };
}

function presentedFlashcardSetIds(board: Dashboard): string[] {
  const ids: string[] = [];
  for (const widget of board.widgets ?? []) {
    if (widget.type !== 'flashcards') continue;
    const id = (widget.config as FlashcardsConfig | undefined)?.presentSetId;
    if (id) ids.push(id);
  }
  return ids;
}

export function flashcardSetShareView(
  id: string,
  data: Partial<FlashcardSet>
): SubShareFlashcardSetView {
  return {
    id,
    title: data.title ?? 'Untitled set',
    termLanguage: data.termLanguage ?? 'en',
    definitionLanguage: data.definitionLanguage ?? 'en',
    cards: data.cards ?? [],
    ...(data.description ? { description: data.description } : {}),
  };
}

async function bundleFlashcardSet(
  hostUid: string,
  setId: string
): Promise<SubShareFlashcardPayload> {
  const snap = await getDoc(doc(db, 'users', hostUid, 'flashcard_sets', setId));
  if (!snap.exists()) throw new Error('flashcard set not found');
  return {
    set: flashcardSetShareView(snap.id, snap.data()),
  };
}

export function subShareNeedsCalendar(
  boards: Dashboard[],
  approved?: readonly string[]
): boolean {
  return subSharePersonalCalendarIds(boards).some(
    (id) => !approved || approved.includes(id)
  );
}

export function subShareNeedsDrive(boards: Dashboard[]): boolean {
  return boards.some(
    (board) =>
      openQuizIds(board).length > 0 ||
      openVideoActivityIds(board).length > 0 ||
      openGuidedLearningSetIds(board).length > 0
  );
}

const CALENDAR_BUNDLE_DAYS = 14;

async function bundleCalendar(
  widget: WidgetData,
  readCalendar: NonNullable<SubShareBundleServices['readCalendar']>,
  approved: readonly string[] | undefined
): Promise<SubShareCalendarPayload> {
  const ids = personalIdsOf(widget).filter(
    (id) => !approved || approved.includes(id)
  );
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start);
  end.setDate(start.getDate() + CALENDAR_BUNDLE_DAYS);
  const perCalendar = await Promise.all(
    ids.map((id) => readCalendar(id, start.toISOString(), end.toISOString()))
  );
  return { events: perCalendar.flat() };
}

function openQuizIds(board: Dashboard): string[] {
  const ids: string[] = [];
  for (const widget of board.widgets ?? []) {
    if (widget.type !== 'quiz') continue;
    const id = (widget.config as QuizConfig | undefined)?.selectedQuizId;
    if (id) ids.push(id);
  }
  return ids;
}

const MAX_BANK_QUIZ_BYTES = 900_000;
const MAX_QUIZ_KEY_BYTES = 900_000;

const keyBytes = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value)).length;

const noBankReader = (): Promise<never> =>
  Promise.reject(new Error('no Drive reader for question banks'));

async function bundleQuiz(
  hostUid: string,
  quizId: string,
  loadQuiz: NonNullable<SubShareBundleServices['loadQuiz']>,
  services: SubShareBundleServices
): Promise<SubShareQuizPayload> {
  const snap = await getDoc(doc(db, 'users', hostUid, 'quizzes', quizId));
  if (!snap.exists()) throw new Error('quiz not found');
  const meta = snap.data() as Partial<QuizMetadata>;
  if (!meta.driveFileId) throw new Error('quiz has no Drive file');
  const data = await loadQuiz(meta.driveFileId);
  const { questions, stimuli, bankSlots, resolvedDriveFileId } =
    await resolveQuizAssignContent(
      { ...data, questions: data.questions ?? [] },
      meta.driveFileId,
      {
        loadBankContentsForQuiz:
          services.loadBankContentsForQuiz ?? noBankReader,
        saveDriveSnapshot: services.saveDriveSnapshot ?? noBankReader,
      }
    );
  const sessionSections = sessionSectionsFor(
    { questions, order: data.order, sections: data.sections },
    bankSlots
  );
  const quiz: SubShareQuizView = {
    id: snap.id,
    title: data.title ?? meta.title ?? 'Quiz',
    questions,
    createdAt: data.createdAt ?? meta.createdAt ?? 0,
    updatedAt: data.updatedAt ?? meta.updatedAt ?? 0,
    ...(stimuli ? { stimuli } : {}),
    ...(data.language ? { language: data.language } : {}),
    ...(sessionSections.length ? { sessionSections } : {}),
    ...(bankSlots?.length ? { sessionBankSlots: bankSlots } : {}),
    ...(resolvedDriveFileId ? { resolvedDriveFileId } : {}),
  };
  if (bankSlots?.length && keyBytes(quiz) > MAX_BANK_QUIZ_BYTES)
    throw new Error('quiz and its question banks are too large to share');
  if (bankSlots?.length || !services.loadTranslation) return { quiz };
  const loadTranslation = services.loadTranslation;
  const translations = await subShareQuizTranslations(
    { loadTranslation },
    meta.translations,
    questions,
    MAX_QUIZ_KEY_BYTES - keyBytes(quiz)
  ).catch((err: unknown) => {
    logError('bundleSubShareContent.quizTranslations', err, { quizId });
    return {};
  });
  return Object.keys(translations).length > 0
    ? { quiz: { ...quiz, translations } }
    : { quiz };
}

function openVideoActivityIds(board: Dashboard): string[] {
  const ids: string[] = [];
  for (const widget of board.widgets ?? []) {
    if (widget.type !== 'video-activity') continue;
    const id = (widget.config as VideoActivityConfig | undefined)
      ?.selectedActivityId;
    if (id) ids.push(id);
  }
  return ids;
}

async function bundleVideoActivity(
  hostUid: string,
  activityId: string,
  loadVideoActivity: NonNullable<SubShareBundleServices['loadVideoActivity']>
): Promise<SubShareVideoActivityPayload> {
  const snap = await getDoc(
    doc(db, 'users', hostUid, 'video_activities', activityId)
  );
  if (!snap.exists()) throw new Error('video activity not found');
  const meta = snap.data() as Partial<VideoActivityMetadata>;
  if (!meta.driveFileId) throw new Error('video activity has no Drive file');
  const data = await loadVideoActivity(meta.driveFileId);
  const activity: SubShareVideoActivityView = {
    id: snap.id,
    title: data.title ?? meta.title ?? 'Video activity',
    youtubeUrl: data.youtubeUrl ?? meta.youtubeUrl ?? '',
    questions: data.questions ?? [],
    createdAt: data.createdAt ?? meta.createdAt ?? 0,
    updatedAt: data.updatedAt ?? meta.updatedAt ?? 0,
    ...(data.videoDuration ? { videoDuration: data.videoDuration } : {}),
    ...videoActivityPlayback(data),
  };
  return { activity };
}

function openGuidedLearningSetIds(board: Dashboard): string[] {
  const ids: string[] = [];
  for (const widget of board.widgets ?? []) {
    if (widget.type !== 'guided-learning') continue;
    const id = (widget.config as GuidedLearningConfig | undefined)?.playerSetId;
    if (id) ids.push(id);
  }
  return ids;
}

function stepForSub(step: GuidedLearningStep): SubShareGuidedLearningStep {
  const {
    tour: _tour,
    web: _web,
    audioStoragePath: _audioStoragePath,
    videoStoragePath: _videoStoragePath,
    narration,
    ...rest
  } = step;
  if (!narration) return rest;
  return {
    ...rest,
    narration: {
      url: narration.url,
      voice: narration.voice,
      durationMs: narration.durationMs,
    },
  };
}

async function bundleGuidedLearning(
  hostUid: string,
  setId: string,
  loadSet: SubShareBundleServices['loadGuidedLearningSet']
): Promise<SubShareGuidedLearningPayload> {
  const snap = await getDoc(
    doc(db, 'users', hostUid, 'guided_learning', setId)
  );
  if (!snap.exists()) {
    const building = await getDoc(doc(db, 'building_guided_learning', setId));
    if (!building.exists()) throw new Error('guided learning set not found');
    const data = normalizeGuidedLearningSet(
      building.data() as GuidedLearningSet
    );
    return { set: guidedLearningShareView(setId, data), building: true };
  }
  const meta = snap.data() as Partial<GuidedLearningSetMetadata>;
  if (!meta.driveFileId)
    throw new Error('guided learning set has no Drive file');
  if (!loadSet) throw new Error('no Drive reader for guided learning');
  const data = normalizeGuidedLearningSet(await loadSet(meta.driveFileId));
  return { set: guidedLearningShareView(snap.id, data, meta.title) };
}

export function guidedLearningShareView(
  id: string,
  data: GuidedLearningSet,
  fallbackTitle?: string
): SubShareGuidedLearningView {
  const {
    authorUid: _authorUid,
    authorName: _authorName,
    updatedByUid: _updatedByUid,
    updatedByName: _updatedByName,
    imagePaths: _imagePaths,
    driveFileIds: _driveFileIds,
    updatedByAt: _updatedByAt,
    tourSetup: _tourSetup,
    webPicturesChecked: _webPicturesChecked,
    webGoal: _webGoal,
    webTourChecked: _webTourChecked,
    webSuggestions: _webSuggestions,
    webFixDismissed: _webFixDismissed,
    webRevisionPictures: _webRevisionPictures,
    steps,
    ...rest
  } = data;
  return {
    ...rest,
    id,
    title: data.title ?? fallbackTitle ?? 'Guided activity',
    steps: (steps ?? []).map(stepForSub),
  };
}

export async function bundleSubShareContent({
  hostUid,
  boards,
  services,
  approvedCalendarIds,
}: {
  hostUid: string;
  boards: Dashboard[];
  services?: SubShareBundleServices;
  approvedCalendarIds?: readonly string[];
}): Promise<SubShareBundle> {
  const items: SubShareBundleItem[] = [];
  const keys: SubShareBundleItem[] = [];
  const failures: SubShareBundleFailure[] = [];
  const bundledAt = Date.now();

  const done = new Set<string>();

  for (const board of boards) {
    for (const widget of migratedDrawings(board)) {
      try {
        const payload = await bundleDrawing(hostUid, board, widget);
        items.push({
          id: subShareContentId('drawing', widget.id),
          doc: {
            kind: 'drawing',
            itemId: widget.id,
            bundledAt,
            payload,
          },
        });
      } catch (err) {
        logError('bundleSubShareContent.drawing', err, {
          boardId: board.id,
          widgetId: widget.id,
        });
        failures.push({
          kind: 'drawing',
          itemId: widget.id,
          label: `Drawing on ${board.name}`,
        });
      }
    }

    for (const id of openNotebookIds(board)) {
      const contentId = subShareContentId('notebook', id);
      if (done.has(contentId)) continue;
      done.add(contentId);
      try {
        const payload = await bundleNotebook(hostUid, id);
        items.push({
          id: contentId,
          doc: { kind: 'notebook', itemId: id, bundledAt, payload },
        });
      } catch (err) {
        logError('bundleSubShareContent.notebook', err, {
          boardId: board.id,
          notebookId: id,
        });
        failures.push({
          kind: 'notebook',
          itemId: id,
          label: `Notebook on ${board.name}`,
        });
      }
    }

    for (const id of openActivityWallIds(board)) {
      const contentId = subShareContentId('activityWall', id);
      if (done.has(contentId)) continue;
      done.add(contentId);
      try {
        const payload = await bundleActivityWall(hostUid, id);
        items.push({
          id: contentId,
          doc: { kind: 'activityWall', itemId: id, bundledAt, payload },
        });
      } catch (err) {
        logError('bundleSubShareContent.activityWall', err, {
          boardId: board.id,
          activityId: id,
        });
        failures.push({
          kind: 'activityWall',
          itemId: id,
          label: `Activity Wall on ${board.name}`,
        });
      }
    }

    for (const id of openProjectIds(board)) {
      const contentId = subShareContentId('project', id);
      if (done.has(contentId)) continue;
      done.add(contentId);
      try {
        const payload = await bundleProject(hostUid, id);
        items.push({
          id: contentId,
          doc: { kind: 'project', itemId: id, bundledAt, payload },
        });
      } catch (err) {
        logError('bundleSubShareContent.project', err, {
          boardId: board.id,
          projectId: id,
        });
        failures.push({
          kind: 'project',
          itemId: id,
          label: `Project on ${board.name}`,
        });
      }
    }

    for (const id of presentedFlashcardSetIds(board)) {
      const contentId = subShareContentId('flashcards', id);
      if (done.has(contentId)) continue;
      done.add(contentId);
      try {
        const payload = await bundleFlashcardSet(hostUid, id);
        items.push({
          id: contentId,
          doc: { kind: 'flashcards', itemId: id, bundledAt, payload },
        });
      } catch (err) {
        logError('bundleSubShareContent.flashcards', err, {
          boardId: board.id,
          setId: id,
        });
        failures.push({
          kind: 'flashcards',
          itemId: id,
          label: `Flashcards on ${board.name}`,
        });
      }
    }

    for (const widget of personalCalendarWidgets(board)) {
      if (
        approvedCalendarIds &&
        !personalIdsOf(widget).some((id) => approvedCalendarIds.includes(id))
      )
        continue;
      const readCalendar = services?.readCalendar;
      try {
        if (!readCalendar) throw new Error('no calendar reader');
        const payload = await bundleCalendar(
          widget,
          readCalendar,
          approvedCalendarIds
        );
        items.push({
          id: subShareContentId('calendar', widget.id),
          doc: { kind: 'calendar', itemId: widget.id, bundledAt, payload },
        });
      } catch (err) {
        logError('bundleSubShareContent.calendar', err, {
          boardId: board.id,
          widgetId: widget.id,
        });
        failures.push({
          kind: 'calendar',
          itemId: widget.id,
          label: `Calendar on ${board.name}`,
        });
      }
    }

    for (const id of customWidgetIds(board)) {
      const contentId = subShareContentId('customWidget', id);
      if (done.has(contentId)) continue;
      done.add(contentId);
      try {
        const payload = await bundleCustomWidget(id);
        items.push({
          id: contentId,
          doc: { kind: 'customWidget', itemId: id, bundledAt, payload },
        });
      } catch (err) {
        logError('bundleSubShareContent.customWidget', err, {
          boardId: board.id,
          customWidgetId: id,
        });
        failures.push({
          kind: 'customWidget',
          itemId: id,
          label: `Custom widget on ${board.name}`,
        });
      }
    }

    for (const id of openQuizIds(board)) {
      const contentId = subShareContentId('quiz', id);
      if (done.has(contentId)) continue;
      done.add(contentId);
      try {
        if (!services?.loadQuiz) throw new Error('no Drive reader for quizzes');
        const payload = await bundleQuiz(
          hostUid,
          id,
          services.loadQuiz,
          services
        );
        keys.push({
          id: contentId,
          doc: { kind: 'quiz', itemId: id, bundledAt, payload },
        });
      } catch (err) {
        logError('bundleSubShareContent.quiz', err, {
          boardId: board.id,
          quizId: id,
        });
        failures.push({
          kind: 'quiz',
          itemId: id,
          label: `Quiz on ${board.name}`,
        });
      }
    }

    for (const id of openVideoActivityIds(board)) {
      const contentId = subShareContentId('videoActivity', id);
      if (done.has(contentId)) continue;
      done.add(contentId);
      try {
        if (!services?.loadVideoActivity) {
          throw new Error('no Drive reader for video activities');
        }
        const payload = await bundleVideoActivity(
          hostUid,
          id,
          services.loadVideoActivity
        );
        keys.push({
          id: contentId,
          doc: { kind: 'videoActivity', itemId: id, bundledAt, payload },
        });
      } catch (err) {
        logError('bundleSubShareContent.videoActivity', err, {
          boardId: board.id,
          activityId: id,
        });
        failures.push({
          kind: 'videoActivity',
          itemId: id,
          label: `Video activity on ${board.name}`,
        });
      }
    }

    for (const id of openGuidedLearningSetIds(board)) {
      const contentId = subShareContentId('guidedLearning', id);
      if (done.has(contentId)) continue;
      done.add(contentId);
      try {
        const payload = await bundleGuidedLearning(
          hostUid,
          id,
          services?.loadGuidedLearningSet
        );
        keys.push({
          id: contentId,
          doc: { kind: 'guidedLearning', itemId: id, bundledAt, payload },
        });
      } catch (err) {
        logError('bundleSubShareContent.guidedLearning', err, {
          boardId: board.id,
          setId: id,
        });
        failures.push({
          kind: 'guidedLearning',
          itemId: id,
          label: `Guided activity on ${board.name}`,
        });
      }
    }
  }

  return { items, keys, failures };
}

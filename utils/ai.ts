import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import {
  WidgetType,
  WidgetConfig,
  GridPosition,
  WidgetPlacement,
  GuidedLearningStep,
  GuidedLearningMode,
  GuidedLearningInteractionType,
  GuidedLearningTourAction,
  InternalToolType,
  MiniAppManifest,
  MiniAppAnswerKey,
} from '@/types';
import { TOOLS } from '@/config/tools';
import { getBoardTemplate } from '@/config/boardTemplates';
import { applyTemplate, type ScreenShape } from '@/utils/boardLayout';
import { reportAiModelConfigFallback } from '@/utils/aiModelConfigFallback';
import { cleanGeneratedStep } from '@/components/widgets/GuidedLearning/utils/generatedStep';

export interface GeneratedMiniApp {
  html: string;
  title: string;
  /** Present when the app was built with results on: its questions and answer key. */
  results?: GeneratedMiniAppResults;
}

export interface GeneratedMiniAppResults {
  collectsResults: boolean;
  manifest: MiniAppManifest;
  answerKey: MiniAppAnswerKey;
}

/** The editor's current questions, sent with an edit so the AI keeps them in step with the code. */
export interface MiniAppResultsContext {
  collectsResults: boolean;
  manifest: MiniAppManifest;
  answerKey: MiniAppAnswerKey;
}

const readGeneratedResults = (
  raw: unknown
): GeneratedMiniAppResults | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<GeneratedMiniAppResults>;
  return {
    collectsResults: r.collectsResults === true,
    manifest: { questions: r.manifest?.questions ?? [] },
    answerKey: { questions: r.answerKey?.questions ?? {} },
  };
};

export interface GeneratedWidget {
  type: WidgetType;
  config: WidgetConfig;
  gridConfig?: GridPosition;
  placement?: WidgetPlacement;
}

interface GeneratedTemplateSlot {
  zoneId: string;
  widgetType: WidgetType;
  config?: WidgetConfig;
}

export type QuizGenType = 'MC' | 'FIB' | 'Matching' | 'Ordering' | 'MA';

export type QuizTypeCounts = Partial<Record<QuizGenType, number>>;

export type VideoQuestionGenType = 'MC' | 'FIB' | 'MA';

export type VideoTypeCounts = Partial<Record<VideoQuestionGenType, number>>;

export interface GeneratedQuestion {
  text: string;
  type?: string;
  correctAnswer?: string;
  incorrectAnswers?: string[];
  acceptableVariants?: string[];
  timeLimit?: number;
}

interface AIResponseData {
  questions?: GeneratedQuestion[];
  cards?: GeneratedFlashcard[];
  html?: string;
  /** `mini-app` with results on: the questions and answer key the server read from the model. */
  results?: unknown;
  title?: string;
  question?: string;
  options?: string[];
  widgets?: GeneratedWidget[];
  templateId?: string;
  slots?: GeneratedTemplateSlot[];
  text?: string;
  videoId?: string;
  rationale?: string;
  _modelConfigUsedFallback?: boolean;
}

export type AIGenerationType =
  | 'mini-app'
  | 'poll'
  | 'dashboard-layout'
  | 'instructional-routine'
  | 'ocr'
  | 'quiz'
  | 'video-activity'
  | 'video-activity-recommend'
  | 'guided-learning'
  | 'flashcards';

export type AISource = 'mini-app' | 'drawing' | 'webcam';

export interface GeneratedVideoQuestion extends GeneratedQuestion {
  timestamp: number;
}

export interface GeneratedVideoActivity {
  title: string;
  questions: GeneratedVideoQuestion[];
  _modelConfigUsedFallback?: boolean;
}

const VIDEO_ACTIVITY_CALL_TIMEOUT_MS = 300_000;

const VIDEO_ACTIVITY_TIMEOUT_ERROR =
  'This video took too long. Try one under 15 minutes.';

const isCallableError = (error: unknown): error is Error & { code: string } =>
  error instanceof Error &&
  'code' in error &&
  typeof error.code === 'string' &&
  error.code.startsWith('functions/');

const isFunctionsDeadlineExceededError = (error: unknown): boolean =>
  isCallableError(error) && error.code === 'functions/deadline-exceeded';

const aiError = (error: unknown, unreachable: string): Error => {
  if (!isCallableError(error)) return new Error(unreachable, { cause: error });
  const bareCode = `functions/${error.message.toLowerCase()}`;
  return new Error(bareCode === error.code ? unreachable : error.message, {
    cause: error,
  });
};

async function callAI(
  payload: {
    type: AIGenerationType;
    prompt?: string;
    image?: string;
    typeCounts?: QuizTypeCounts;
    count?: number;
    source?: AISource;
    html?: string;
    /** `mini-app` only: build a graded app, with the editor's questions on an edit. */
    results?: true | MiniAppResultsContext;
    layoutMode?: 'templates';
    allowedWidgets?: string[];
  },
  unreachableMessage: string
): Promise<AIResponseData> {
  try {
    const generateWithAI = httpsCallable<
      {
        type: AIGenerationType;
        prompt?: string;
        image?: string;
        typeCounts?: QuizTypeCounts;
        count?: number;
        source?: AISource;
        html?: string;
        results?: true | MiniAppResultsContext;
        layoutMode?: 'templates';
        allowedWidgets?: string[];
      },
      AIResponseData
    >(functions, 'generateWithAI', { timeout: 310_000 });

    const result = await generateWithAI(payload);
    reportAiModelConfigFallback(result.data?._modelConfigUsedFallback);
    if (result.data && '_modelConfigUsedFallback' in result.data) {
      delete result.data._modelConfigUsedFallback;
    }
    return result.data;
  } catch (error) {
    console.error('AI Generation Error:', error);
    throw aiError(error, unreachableMessage);
  }
}

export async function extractTextWithGemini(
  base64Image: string,
  source?: Extract<AISource, 'drawing' | 'webcam'>
): Promise<string> {
  const data = await callAI(
    { type: 'ocr', image: base64Image, ...(source ? { source } : {}) },
    "Couldn't read the text. Check your connection and try again."
  );

  if (typeof data.text !== 'string') {
    throw new Error('Invalid response format from AI');
  }

  return data.text;
}

export async function generateMiniAppCode(
  prompt: string,
  graded = false
): Promise<GeneratedMiniApp> {
  const data = await callAI(
    {
      type: 'mini-app',
      prompt,
      source: 'mini-app',
      ...(graded ? { results: true } : {}),
    },
    "Couldn't make this app. Check your connection and try again."
  );

  if (!data.html || !data.title) {
    throw new Error('Invalid response format from AI');
  }

  const results = graded ? readGeneratedResults(data.results) : undefined;
  return {
    title: data.title,
    html: data.html,
    ...(results ? { results } : {}),
  };
}

export async function editMiniAppCode(
  html: string,
  instruction: string,
  results?: MiniAppResultsContext
): Promise<GeneratedMiniApp> {
  const data = await callAI(
    {
      type: 'mini-app',
      prompt: instruction,
      source: 'mini-app',
      html,
      ...(results ? { results } : {}),
    },
    "Couldn't edit this app. Check your connection and try again."
  );

  if (!data.html) {
    throw new Error('Invalid response format from AI');
  }

  const graded = results ? readGeneratedResults(data.results) : undefined;
  return {
    title: data.title ?? '',
    html: data.html,
    ...(graded ? { results: graded } : {}),
  };
}

export interface GeneratedPoll {
  question: string;
  options: string[];
}

export async function generatePoll(topic: string): Promise<GeneratedPoll> {
  const data = await callAI(
    { type: 'poll', prompt: topic },
    "Couldn't make this poll. Check your connection and try again."
  );

  if (!data.question || !Array.isArray(data.options)) {
    throw new Error('Invalid response format from AI');
  }

  return {
    question: data.question,
    options: data.options.map((o) => String(o)),
  };
}

export interface TemplateLayoutOptions {
  screen: ScreenShape;
  canUseWidget?: (type: WidgetType) => boolean;
}

export function placeTemplateLayout(
  data: { templateId?: unknown; slots?: unknown },
  options: TemplateLayoutOptions
): GeneratedWidget[] {
  const template =
    typeof data.templateId === 'string'
      ? getBoardTemplate(data.templateId)
      : undefined;
  if (!template || !Array.isArray(data.slots)) {
    throw new Error('Invalid response format from AI');
  }
  const validTypes = new Set<string>(TOOLS.map((t) => t.type));
  const fills = (data.slots as unknown[]).flatMap((slot) => {
    if (!slot || typeof slot !== 'object') return [];
    const { zoneId, widgetType, config } = slot as Record<string, unknown>;
    if (typeof zoneId !== 'string' || typeof widgetType !== 'string') {
      return [];
    }
    if (!validTypes.has(widgetType)) return [];
    const type = widgetType as WidgetType;
    if (options.canUseWidget && !options.canUseWidget(type)) return [];
    const safeConfig =
      config && typeof config === 'object' && !Array.isArray(config)
        ? (config as WidgetConfig)
        : ({} as WidgetConfig);
    return [{ zoneId, type, config: safeConfig }];
  });
  const { placements } = applyTemplate(template, fills, options.screen);
  return placements.map(({ type, config, rect }) => ({
    type,
    config,
    placement: {
      xProp: rect.xProp,
      yProp: rect.yProp,
      wProp: rect.wProp,
      hProp: rect.hProp,
      aspectRatio: rect.aspectRatio,
    },
  }));
}

const INTERNAL_TOOLS: Record<InternalToolType, true> = {
  record: true,
  magic: true,
  remote: true,
};

const isInternalTool = (
  type: WidgetType | InternalToolType
): type is InternalToolType => type in INTERNAL_TOOLS;

export function allowedWidgetTypes(
  canUseWidget: (type: WidgetType) => boolean
) {
  return TOOLS.flatMap(({ type }) =>
    isInternalTool(type) || !canUseWidget(type) ? [] : [type]
  );
}

export async function generateDashboardLayout(
  description: string,
  templates?: TemplateLayoutOptions
): Promise<GeneratedWidget[]> {
  const data = await callAI(
    templates
      ? {
          type: 'dashboard-layout',
          prompt: description,
          layoutMode: 'templates',
          ...(templates.canUseWidget
            ? { allowedWidgets: allowedWidgetTypes(templates.canUseWidget) }
            : {}),
        }
      : { type: 'dashboard-layout', prompt: description },
    "Couldn't make this layout. Check your connection and try again."
  );

  if (templates && typeof data.templateId === 'string') {
    const placed = placeTemplateLayout(data, templates);
    if (placed.length === 0) {
      throw new Error(
        "AI couldn't generate any widgets for this description. Please try a more specific lesson plan."
      );
    }
    return placed;
  }

  if (!data.widgets || !Array.isArray(data.widgets)) {
    throw new Error('Invalid response format from AI');
  }

  if (data.widgets.length === 0) {
    throw new Error(
      "AI couldn't generate any widgets for this description. Please try a more specific lesson plan."
    );
  }

  const validTypes = TOOLS.map((t) => t.type);
  const validWidgets = data.widgets
    .filter((w) => validTypes.includes(w.type))
    .filter((w) => !templates?.canUseWidget || templates.canUseWidget(w.type))
    .map(({ type, config, gridConfig }) =>
      gridConfig === undefined ? { type, config } : { type, config, gridConfig }
    );

  if (validWidgets.length === 0) {
    throw new Error('AI generated invalid widget types.');
  }

  return validWidgets;
}

export interface GeneratedQuiz {
  title: string;
  questions: GeneratedQuestion[];
}

export async function generateQuiz(
  prompt: string,
  typeCounts: QuizTypeCounts
): Promise<GeneratedQuiz> {
  const data = await callAI(
    { type: 'quiz', prompt, typeCounts },
    "Couldn't draft this quiz. Check your connection and try again."
  );

  if (
    !data.title ||
    !Array.isArray(data.questions) ||
    data.questions.length === 0
  ) {
    throw new Error(
      'Invalid response format from AI: quiz must have at least one question'
    );
  }

  return {
    title: data.title,
    questions: data.questions,
  };
}

export interface GeneratedFlashcard {
  term: string;
  definition: string;
}

export async function generateFlashcards(
  prompt: string,
  count: number
): Promise<{ title: string; cards: GeneratedFlashcard[] }> {
  const data = await callAI(
    { type: 'flashcards', prompt, count },
    "Couldn't draft these cards. Check your connection and try again."
  );
  const cards = (data.cards ?? []).filter(
    (card) =>
      typeof card?.term === 'string' &&
      typeof card.definition === 'string' &&
      card.term.trim() !== '' &&
      card.definition.trim() !== ''
  );
  if (cards.length === 0) {
    throw new Error("AI couldn't make any cards. Try again in a few minutes.");
  }
  return { title: data.title ?? '', cards };
}

export async function generateVideoActivity(
  url: string,
  typeCounts: VideoTypeCounts,
  durationSeconds?: number,
  source?: 'import'
): Promise<GeneratedVideoActivity> {
  try {
    const fn = httpsCallable<
      {
        url: string;
        typeCounts: VideoTypeCounts;
        durationSeconds?: number;
        source?: 'import';
      },
      GeneratedVideoActivity
    >(functions, 'generateVideoActivity', {
      timeout: VIDEO_ACTIVITY_CALL_TIMEOUT_MS,
    });

    const result = await fn({
      url,
      typeCounts,
      durationSeconds,
      ...(source ? { source } : {}),
    });
    reportAiModelConfigFallback(result.data._modelConfigUsedFallback);

    if (
      !result.data.title ||
      !Array.isArray(result.data.questions) ||
      result.data.questions.length === 0
    ) {
      throw new Error(
        'Invalid response format from AI: activity must have at least one question'
      );
    }

    const { _modelConfigUsedFallback: _omit, ...payload } = result.data;
    return payload;
  } catch (error) {
    console.error('Video Activity Generation Error:', error);
    if (isFunctionsDeadlineExceededError(error)) {
      throw new Error(VIDEO_ACTIVITY_TIMEOUT_ERROR, { cause: error });
    }

    if (error instanceof Error && !isCallableError(error)) throw error;
    throw aiError(
      error,
      "Couldn't make questions from this video. Check your connection and try again."
    );
  }
}

export interface VideoActivityRecommendation {
  videoId: string;
  title: string;
  rationale: string;
}

export async function recommendVideoForActivity(
  topic: string
): Promise<VideoActivityRecommendation | null> {
  const trimmed = topic.trim();
  if (trimmed.length === 0) {
    throw new Error('A topic or objective is required.');
  }
  const data = await callAI(
    { type: 'video-activity-recommend', prompt: trimmed },
    "Couldn't find a video. Check your connection and try again."
  );
  if (
    typeof data.videoId !== 'string' ||
    !/^[A-Za-z0-9_-]{11}$/.test(data.videoId)
  ) {
    return null;
  }
  return {
    videoId: data.videoId,
    title: typeof data.title === 'string' ? data.title : '',
    rationale: typeof data.rationale === 'string' ? data.rationale : '',
  };
}

export async function transcribeVideoWithGemini(
  url: string,
  typeCounts: VideoTypeCounts,
  durationSeconds?: number
): Promise<GeneratedVideoActivity> {
  try {
    const fn = httpsCallable<
      {
        url: string;
        typeCounts: VideoTypeCounts;
        durationSeconds?: number;
      },
      GeneratedVideoActivity
    >(functions, 'transcribeVideoWithGemini', {
      timeout: VIDEO_ACTIVITY_CALL_TIMEOUT_MS,
    });

    const result = await fn({ url, typeCounts, durationSeconds });

    if (
      !result.data.title ||
      !Array.isArray(result.data.questions) ||
      result.data.questions.length === 0
    ) {
      throw new Error('Invalid response format from AI');
    }

    return result.data;
  } catch (error) {
    console.error('Audio Transcription Error:', error);
    if (isFunctionsDeadlineExceededError(error)) {
      throw new Error(VIDEO_ACTIVITY_TIMEOUT_ERROR, { cause: error });
    }
    if (error instanceof Error && !isCallableError(error)) throw error;
    throw aiError(
      error,
      "Couldn't make questions from this video. Check your connection and try again."
    );
  }
}

export interface GeneratedGuidedLearning {
  suggestedTitle: string;
  suggestedMode: GuidedLearningMode;
  steps: GuidedLearningStep[];
}

interface AIGuidedLearningResponse {
  suggestedTitle?: string;
  suggestedMode?: string;
  steps?: unknown[];
  _modelConfigUsedFallback?: boolean;
}

export interface GuidedLearningImageInput {
  base64: string;
  mimeType: string;
  caption?: string;
}

export async function generateGuidedLearning(
  images: GuidedLearningImageInput[],
  prompt?: string
): Promise<GeneratedGuidedLearning> {
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error('At least one image is required.');
  }

  try {
    const fn = httpsCallable<
      { images: GuidedLearningImageInput[]; prompt?: string },
      AIGuidedLearningResponse
    >(functions, 'generateGuidedLearning', { timeout: 190_000 });

    const result = await fn({ images, prompt });
    const data = result.data;
    reportAiModelConfigFallback(data._modelConfigUsedFallback);

    if (
      !data.suggestedTitle ||
      !Array.isArray(data.steps) ||
      data.steps.length === 0
    ) {
      throw new Error('Invalid response format from AI');
    }

    const validModes: GuidedLearningMode[] = [
      'structured',
      'guided',
      'explore',
    ];
    const suggestedMode: GuidedLearningMode = validModes.includes(
      data.suggestedMode as GuidedLearningMode
    )
      ? (data.suggestedMode as GuidedLearningMode)
      : 'structured';

    const validInteractionTypes: GuidedLearningInteractionType[] = [
      'text-popover',
      'tooltip',
      'pan-zoom',
      'pan-zoom-spotlight',
      'spotlight',
      'question',
    ];

    const maxImageIndex = images.length - 1;
    const validatedSteps = data.steps
      .map((step, index) => {
        if (typeof step !== 'object' || step === null) return null;
        const s = step as Record<string, unknown>;
        const id =
          typeof s.id === 'string' && s.id.trim().length > 0
            ? s.id
            : `step-${index + 1}`;
        const xPct =
          typeof s.xPct === 'number'
            ? Math.max(0, Math.min(100, s.xPct))
            : null;
        const yPct =
          typeof s.yPct === 'number'
            ? Math.max(0, Math.min(100, s.yPct))
            : null;
        const interactionType =
          typeof s.interactionType === 'string' &&
          validInteractionTypes.includes(
            s.interactionType as GuidedLearningInteractionType
          )
            ? (s.interactionType as GuidedLearningInteractionType)
            : null;
        if (xPct === null || yPct === null || interactionType === null)
          return null;
        const rawIndex = typeof s.imageIndex === 'number' ? s.imageIndex : 0;
        const imageIndex =
          rawIndex >= 0 && rawIndex <= maxImageIndex ? rawIndex : 0;
        return cleanGeneratedStep(s, {
          id,
          xPct,
          yPct,
          interactionType,
          imageIndex,
        });
      })
      .filter((s): s is GuidedLearningStep => s !== null);

    if (validatedSteps.length === 0) {
      throw new Error('AI returned no valid guided learning steps');
    }

    return {
      suggestedTitle: data.suggestedTitle,
      suggestedMode,
      steps: validatedSteps,
    };
  } catch (error) {
    console.error('Guided Learning Generation Error:', error);
    if (error instanceof Error && !isCallableError(error)) throw error;
    throw aiError(
      error,
      "Couldn't draft these steps. Check your connection and try again."
    );
  }
}

export function buildPromptWithFileContext(
  prompt: string,
  fileContext: string | null,
  fileName: string | null
): string {
  if (!fileContext) return prompt;
  const prefix = `Context from attached file (${fileName}):\n\n${fileContext}`;
  return prompt ? `${prefix}\n\n${prompt}` : prefix;
}

export interface StepTextDraftInput {
  imageBase64: string;
  mimeType: string;
  anchorLabel: string;
  accessibleName: string;
  action: GuidedLearningTourAction;
}

export async function draftGuidedLearningStepText(
  steps: StepTextDraftInput[],
  goal?: string
): Promise<{ label: string; text: string }[]> {
  const fn = httpsCallable<
    { steps: StepTextDraftInput[]; goal?: string },
    { steps: { label: string; text: string }[] }
  >(functions, 'draftGuidedLearningStepTextV1', {
    timeout: 190_000,
  });
  const result = await fn(goal ? { steps, goal } : { steps });
  return result.data.steps;
}

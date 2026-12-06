// MCP Apps preview cards: the ui:// page and the data each card draws.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { ToolContext } from './activity';
import { publicOrigin } from './config';
import type { FlashcardCard, FlashcardSet } from './flashcardStore';
import {
  questionNeedsKey,
  toFriendlyQuestion,
  type QuizContent,
  type QuizKind,
  type StoredQuestion,
} from './quizStore';
import { rubricMaxPoints, type Rubric } from './rubricShape';
import { run } from './toolKit';
import {
  toFriendlyVideoQuestion,
  type VideoContent,
  type VideoQuestion,
} from './videoStore';
import { safeErr } from '../safeLog';

/** Bump the suffix when the page changes shape, so Claude never pairs new data with a cached old page. */
export const PREVIEW_URI = 'ui://spartboard/preview-v3';
export const APP_MIME = 'text/html;profile=mcp-app';
/** Where `vite.mcp-app.config.ts` puts the card page on the app's own hosting. */
export const CARD_PAGE_PATH = '/mcp-app/mcpApps/quiz-preview.html';
/** Present only in the card page, so the SPA fallback is never cached as the card. */
export const CARD_MARKER = 'spartboard-mcp-card';
const CARD_CACHE_MS = 5 * 60 * 1000;

/** Google Fonts (Lexend), plus the hosts quiz pictures are served from. */
const MEDIA_HOSTS = [
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
  'https://firebasestorage.googleapis.com',
  'https://storage.googleapis.com',
  'https://lh3.googleusercontent.com',
  'https://drive.google.com',
];

const FALLBACK_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light"></head><body style="margin:0;background:#fff;font:14px system-ui,sans-serif;color:#475569"><p style="padding:16px">This preview could not load. Open the quiz in SpartBoard to see it.</p></body></html>';

const cardCache = new Map<
  string,
  { origin: string; html: string; at: number }
>();

/** The card page from the deployed app, with a base URL so its /mcp-app and /mathlive paths load from there. */
export async function cardHtml(
  fetcher: typeof fetch = fetch,
  now = Date.now(),
  path = CARD_PAGE_PATH,
  fallback = FALLBACK_HTML
): Promise<string> {
  const origin = publicOrigin();
  const cached = cardCache.get(path);
  if (cached && cached.origin === origin && now - cached.at < CARD_CACHE_MS) {
    return cached.html;
  }
  try {
    const res = await fetcher(`${origin}${path}`);
    if (!res.ok) throw new Error(`card page ${res.status}`);
    const page = await res.text();
    if (!page.includes('<head>')) throw new Error('card page has no head');
    // Absolute asset URLs, so the card still loads in a host that ignores the base URL.
    const html = page
      .replace(/\b(src|href)="\/(?!\/)/g, `$1="${origin}/`)
      .replace('<head>', `<head><base href="${origin}/">`);
    // A page without the marker (live app older than this code, or the SPA fallback) is served but not cached.
    if (page.includes(CARD_MARKER))
      cardCache.set(path, { origin, html, at: now });
    return html;
  } catch (err) {
    console.error('[mcpServer] app page failed to load', {
      path,
      err: safeErr(err),
    });
    return fallback;
  }
}

export function resetCardCacheForTests(): void {
  cardCache.clear();
}

/** The sketch canvas page: the Playground editor in a Claude chat. Bump the suffix when the page changes shape. */
export const SKETCH_CANVAS_URI = 'ui://spartboard/sketch-canvas-v1';
export const SKETCH_CANVAS_PATH = '/mcp-app/mcpApps/sketch-canvas.html';

const SKETCH_FALLBACK_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light"></head><body style="margin:0;background:#fff;font:14px system-ui,sans-serif;color:#475569"><p style="padding:16px">This sketch could not load. Open it in SpartBoard.</p></body></html>';

/** Tool `_meta` that shows the sketch canvas. */
export const sketchCanvasMeta: Record<string, unknown> = {
  ui: { resourceUri: SKETCH_CANVAS_URI },
  'ui/resourceUri': SKETCH_CANVAS_URI,
};

/** Tool `_meta` for a tool only the canvas calls; Claude never sees it. */
export const sketchCanvasOnlyMeta: Record<string, unknown> = {
  ui: { resourceUri: SKETCH_CANVAS_URI, visibility: ['app'] },
};

/** Tool `_meta` that points Claude at the preview page (both the nested and the legacy flat key). */
export const previewMeta: Record<string, unknown> = {
  ui: { resourceUri: PREVIEW_URI },
  'ui/resourceUri': PREVIEW_URI,
};

const PREVIEW_NOTE =
  'The teacher sees this as a preview card in the chat, so do not repeat its questions or criteria. Messages that start with "From the preview card" come from that card.';

export function registerAppResources(server: McpServer): void {
  server.registerResource(
    'SpartBoard preview',
    PREVIEW_URI,
    {
      mimeType: APP_MIME,
      description:
        'Preview card for quizzes, question banks, rubrics, flashcard sets and video activities.',
    },
    async () => {
      const origin = publicOrigin();
      return {
        contents: [
          {
            uri: PREVIEW_URI,
            mimeType: APP_MIME,
            text: await cardHtml(),
            _meta: {
              ui: {
                prefersBorder: true,
                csp: {
                  resourceDomains: [origin, ...MEDIA_HOSTS],
                  baseUriDomains: [origin],
                },
              },
            },
          },
        ],
      };
    }
  );

  server.registerResource(
    'SpartBoard sketch canvas',
    SKETCH_CANVAS_URI,
    {
      mimeType: APP_MIME,
      description:
        'The Playground canvas for a sketch, where an admin moves and edits its Frames and Pieces.',
    },
    async () => {
      const origin = publicOrigin();
      return {
        contents: [
          {
            uri: SKETCH_CANVAS_URI,
            mimeType: APP_MIME,
            text: await cardHtml(
              fetch,
              Date.now(),
              SKETCH_CANVAS_PATH,
              SKETCH_FALLBACK_HTML
            ),
            _meta: {
              ui: {
                prefersBorder: true,
                csp: {
                  resourceDomains: [origin, ...MEDIA_HOSTS],
                  baseUriDomains: [origin],
                  // Working widget Frames run on sample data in pages from the app's own hosting.
                  frameDomains: [origin],
                },
              },
            },
          },
        ],
      };
    }
  );
}

/** run() plus the card data the preview card draws. */
export async function runWithPreview(
  name: string,
  ctx: ToolContext,
  body: () => Promise<{
    result: Record<string, unknown>;
    view: Record<string, unknown>;
  }>
): Promise<CallToolResult> {
  let view: Record<string, unknown> | null = null;
  const out = await run(name, ctx, async () => {
    const made = await body();
    view = made.view;
    return { ...made.result, preview_shown: PREVIEW_NOTE };
  });
  return out.isError || !view ? out : { ...out, structuredContent: view };
}

/** A rubric as the card draws it; level ids are left out because the card never edits. */
export function rubricCard(rubric: Rubric) {
  return {
    title: rubric.title,
    description: rubric.description ?? '',
    max_points: rubricMaxPoints(rubric.criteria ?? []),
    criteria: (rubric.criteria ?? []).map((c) => ({
      name: c.name,
      description: c.description ?? '',
      examples: c.guide?.examples ?? [],
      levels: (c.levels ?? []).map((l) => ({
        label: l.label,
        points: l.points,
        description: l.description ?? '',
      })),
    })),
  };
}

export function rubricView(rubric: Rubric) {
  return {
    view: 'rubric',
    rubric_id: rubric.id,
    updated_at: rubric.updatedAt,
    open_url: publicOrigin(),
    ...rubricCard(rubric),
  };
}

const questionPoints = (q: StoredQuestion): number =>
  typeof q.points === 'number' ? q.points : 1;

/** JSON with object keys sorted, so key order never reads as a change. */
function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        )
      : v
  );
}

/** Question ids that are new or differ from the saved version before this edit. */
export function changedQuestionIds(
  previous: StoredQuestion[],
  next: StoredQuestion[]
): string[] {
  const before = new Map(previous.map((q) => [q.id, stableStringify(q)]));
  return next
    .filter((q) => before.get(q.id) !== stableStringify(q))
    .map((q) => q.id);
}

export function quizView(
  kind: QuizKind,
  content: QuizContent,
  meta: Record<string, unknown>,
  edit?: { changed: readonly string[]; removed: number }
) {
  const changedSet = new Set(edit?.changed ?? []);
  const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  return {
    view: 'quiz',
    kind,
    id: content.id,
    title: content.title,
    shared_with_plc: Boolean(meta.sync),
    updated_at: content.updatedAt,
    total_points: content.questions.reduce((s, q) => s + questionPoints(q), 0),
    missing_answer_keys: content.questions.filter(questionNeedsKey).length,
    sections: count(content.sections),
    passages: count(content.stimuli),
    bank_pulls: count(content.bankSlots),
    removed_questions: edit?.removed ?? 0,
    open_url: publicOrigin(),
    // The saved quiz and its settings, so the card can run the real student player.
    quiz: content,
    behavior: (meta.behavior as Record<string, unknown> | undefined) ?? null,
    questions: content.questions.map((q, i) => {
      const snapshot = q.rubricSnapshot as Rubric | undefined;
      return {
        n: i + 1,
        ...toFriendlyQuestion(q),
        points: questionPoints(q),
        changed: changedSet.has(q.id),
        rubric: snapshot
          ? {
              ...rubricCard(snapshot),
              shown_to_students: q.rubricVisibleToStudents === true,
            }
          : null,
      };
    }),
  };
}

const sameCard = (a: FlashcardCard, b: FlashcardCard): boolean =>
  a.term === b.term &&
  a.definition === b.definition &&
  (a.termImageUrl ?? null) === (b.termImageUrl ?? null) &&
  (a.definitionImageUrl ?? null) === (b.definitionImageUrl ?? null);

export function flashcardView(set: FlashcardSet, previous?: FlashcardSet) {
  const before = new Map((previous?.cards ?? []).map((c) => [c.id, c]));
  const changed = (card: FlashcardCard): boolean => {
    if (!previous) return false;
    const old = before.get(card.id);
    return !old || !sameCard(old, card);
  };
  return {
    view: 'flashcards',
    set_id: set.id,
    title: set.title,
    description: set.description ?? '',
    term_language: set.termLanguage,
    definition_language: set.definitionLanguage,
    updated_at: set.updatedAt,
    open_url: publicOrigin(),
    cards: set.cards.map((c, i) => ({
      n: i + 1,
      id: c.id,
      term: c.term,
      definition: c.definition,
      term_image_url: c.termImageUrl ?? null,
      definition_image_url: c.definitionImageUrl ?? null,
      changed: changed(c),
    })),
  };
}

const VIDEO_KEY_FIELDS = [
  'text',
  'type',
  'timestamp_seconds',
  'correct_answer',
  'correct_answers',
  'incorrect_answers',
  'accepted_alternates',
] as const;

const fieldValue = (v: unknown): string =>
  Array.isArray(v)
    ? v.join('\u0000')
    : typeof v === 'string' || typeof v === 'number'
      ? String(v)
      : '';

export function videoView(
  activityId: string,
  content: VideoContent,
  meta: Record<string, unknown>,
  previous?: VideoContent
) {
  const before = new Map(
    (previous?.questions ?? []).map((q) => [q.id, toFriendlyVideoQuestion(q)])
  );
  const changed = (q: VideoQuestion): boolean => {
    if (!previous) return false;
    const old = before.get(q.id) as Record<string, unknown> | undefined;
    if (!old) return true;
    const now = toFriendlyVideoQuestion(q) as Record<string, unknown>;
    return VIDEO_KEY_FIELDS.some(
      (k) => fieldValue(old[k]) !== fieldValue(now[k])
    );
  };
  return {
    view: 'video',
    activity_id: activityId,
    title: content.title,
    youtube_url: content.youtubeUrl,
    shared_with_plc: Boolean(meta.sync),
    updated_at: content.updatedAt,
    open_url: publicOrigin(),
    questions: content.questions.map((q, i) => ({
      n: i + 1,
      ...toFriendlyVideoQuestion(q),
      points: typeof q.points === 'number' ? q.points : 1,
      changed: changed(q),
    })),
  };
}

// The Schoology discussion reader (docs/plans/IMPORT.md D10): the teacher's prompt only, never the posts under it.

import {
  IMPORT_MAX_DISCUSSION_CHARS,
  IMPORT_MAX_TITLE_CHARS,
  type ImportBlock,
  type ImportDiscussion,
} from '@/utils/import/contract';
import { readBlocks } from '../send/readPage';
import { isSchoologyHost, pageTitle } from './page';

export type DiscussionRead =
  | {
      ok: true;
      title: string;
      discussion: ImportDiscussion;
      blocks: ImportBlock[];
    }
  | { ok: false; reason: string };

const DISCUSSION =
  /^\/(?:course|group)\/\d+\/(?:materials\/)?discussion\/view\/(\d+)\/?$/;

/** The discussion id on a course or group discussion page; null elsewhere. */
export function schoologyDiscussionId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !isSchoologyHost(u.hostname)) return null;
    return DISCUSSION.exec(u.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Where students' posts and replies sit; nothing inside these is ever read. */
export const POSTS =
  '#s_comments, .s_comments_level, .discussion-comments, .s-comments-post, .comment, [id^="comment-"], [id^="s_comment"]';

// The prompt's container, most specific first; generic rich text is never guessed, since a post uses it too.
const PROMPT_BOXES = [
  '.discussion-content',
  '.discussion-prompt',
  '.discussion-body',
  '#discussion-body',
];

/** The prompt's element: the first prompt box with text that neither is nor holds a post. */
export function promptElement(doc: Document): Element | null {
  for (const selector of PROMPT_BOXES)
    for (const el of Array.from(doc.querySelectorAll(selector)))
      if (
        !el.closest(POSTS) &&
        !el.querySelector(POSTS) &&
        el.textContent?.trim()
      )
        return el;
  return null;
}

const titleOf = (doc: Document): string => {
  const heading = doc
    .querySelector('#main-inner h2.page-title, h2.page-title')
    ?.textContent?.trim();
  return (heading || pageTitle(doc) || 'Discussion').slice(
    0,
    IMPORT_MAX_TITLE_CHARS
  );
};

export function readSchoologyDiscussion(doc: Document): DiscussionRead {
  const el = promptElement(doc);
  if (!el) return { ok: false, reason: 'No discussion prompt was found.' };
  const blocks = readBlocks(el);
  const prompt = blocks
    .map((b) =>
      b.type === 'table'
        ? b.rows.map((r) => r.cells.join(' ')).join('\n')
        : b.text
    )
    .join('\n\n')
    .slice(0, IMPORT_MAX_DISCUSSION_CHARS)
    .trim();
  if (!prompt) return { ok: false, reason: 'The discussion prompt is empty.' };
  const title = titleOf(doc);
  return {
    ok: true,
    title,
    discussion: { prompt },
    blocks: [{ type: 'heading', level: 1, text: title }, ...blocks],
  };
}

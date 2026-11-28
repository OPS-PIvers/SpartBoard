import { describe, expect, it } from 'vitest';
import { sendNote } from './sendNote';

describe('sendNote', () => {
  it('says what was sent', () => {
    expect(
      sendNote({ kind: 'reply', reply: { ok: true, blocks: 3, images: 1 } })
    ).toEqual({
      ok: true,
      open: 'import',
      text: 'Sent this page to SpartBoard.',
    });
    expect(
      sendNote({
        kind: 'reply',
        reply: { ok: true, blocks: 1, images: 0 },
        selectionOnly: true,
      }).text
    ).toBe('Sent your selection to SpartBoard.');
  });

  it('says when a lesson went, and refuses a video stored on Edpuzzle', () => {
    const reply = { ok: true, blocks: 3, images: 0 };
    expect(
      sendNote({ kind: 'reply', reply, lesson: { skipped: 0 } }).text
    ).toBe('Sent this lesson to SpartBoard.');
    expect(
      sendNote({ kind: 'reply', reply, lesson: { skipped: 2 } }).text
    ).toMatch(/2 questions SpartBoard has no kind for were skipped/);
    expect(
      sendNote({ kind: 'reply', reply, fellBack: 'edpuzzle' }).text
    ).toMatch(/^The Edpuzzle reader couldn't read this page/);
    const refused = sendNote({ kind: 'not-youtube' });
    expect(refused.ok).toBe(false);
    expect(refused.text).toMatch(/stored on Edpuzzle/);
  });

  it('says how many cards a Quizlet set sent, or that its reader fell back', () => {
    const reply = { ok: true, blocks: 2, images: 0 };
    expect(sendNote({ kind: 'reply', reply, cards: 24 })).toEqual({
      ok: true,
      open: 'import',
      text: 'Sent this set to SpartBoard (24 cards).',
    });
    expect(
      sendNote({ kind: 'reply', reply, fellBack: 'quizlet' }).text
    ).toMatch(/^The Quizlet reader couldn't read this page/);
    expect(
      sendNote({
        kind: 'reply',
        reply: { ok: false, why: 'offline' },
        cards: 3,
      }).ok
    ).toBe(false);
  });

  it('says a Google Form was sent, or that its reader fell back', () => {
    const reply = { ok: true, blocks: 2, images: 0 };
    expect(sendNote({ kind: 'reply', reply, questions: 12 })).toEqual({
      ok: true,
      open: 'import',
      text: 'Sent to SpartBoard.',
    });
    expect(
      sendNote({ kind: 'reply', reply, fellBack: 'google-forms' }).text
    ).toBe('Form couldn’t be read. Page text was sent to SpartBoard.');
  });

  it('says a Schoology rubric or discussion was sent, or what went wrong', () => {
    const reply = { ok: true, blocks: 2, images: 0 };
    expect(sendNote({ kind: 'reply', reply, schoology: 'rubric' })).toEqual({
      ok: true,
      open: 'import',
      text: 'Sent this rubric to SpartBoard.',
    });
    expect(
      sendNote({ kind: 'reply', reply, schoology: 'discussion' }).text
    ).toBe('Sent this discussion prompt to SpartBoard.');
    expect(
      sendNote({ kind: 'reply', reply, fellBack: 'schoology-rubric' }).text
    ).toBe('Rubric couldn’t be read. Page text was sent to SpartBoard.');
    expect(sendNote({ kind: 'no-prompt' })).toEqual({
      ok: false,
      text: 'This discussion couldn’t be read. Select the prompt and send it again.',
    });
    expect(
      sendNote({
        kind: 'reply',
        reply: { ok: false, why: 'offline' },
        schoology: 'rubric',
      }).ok
    ).toBe(false);
  });

  it('says when a reader fell back to the page text', () => {
    expect(
      sendNote({
        kind: 'reply',
        reply: { ok: true, blocks: 1, images: 0 },
        fellBack: true,
      }).text
    ).toMatch(/quiz reader couldn't read this page/);
  });

  it("prefers the server's own refusal and names a block", () => {
    expect(
      sendNote({
        kind: 'reply',
        reply: { ok: false, why: 'no-access', message: 'Too many sends.' },
      })
    ).toEqual({ ok: false, text: 'Too many sends.' });
    expect(sendNote({ kind: 'blocked' }).ok).toBe(false);
    expect(sendNote({ kind: 'empty', selectionOnly: true }).text).toMatch(
      /no text that can be sent/
    );
    expect(sendNote({ kind: 'reply', reply: undefined }).ok).toBe(false);
  });
});

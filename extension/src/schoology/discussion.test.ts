import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSchoologyDiscussion, schoologyDiscussionId } from './discussion';

const FIXTURE = readFileSync(
  resolve(__dirname, 'fixtures/discussion.html'),
  'utf8'
);

const doc = (html: string, title = 'Discussion | Schoology') => {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.title = title;
  return d;
};

describe('schoologyDiscussionId', () => {
  it('knows course and group discussion pages', () => {
    expect(
      schoologyDiscussionId(
        'https://orono.schoology.com/course/7595131723/materials/discussion/view/8701234567'
      )
    ).toBe('8701234567');
    expect(
      schoologyDiscussionId(
        'https://orono.schoology.com/group/123/discussion/view/456'
      )
    ).toBe('456');
    expect(
      schoologyDiscussionId('https://orono.schoology.com/course/1/materials')
    ).toBeNull();
    expect(
      schoologyDiscussionId('https://example.com/course/1/discussion/view/2')
    ).toBeNull();
  });
});

describe('readSchoologyDiscussion', () => {
  it('reads the prompt and its title', () => {
    const read = readSchoologyDiscussion(doc(FIXTURE));
    expect(read.ok && read.title).toBe('Is it ever fair to break a rule?');
    expect(read.ok && read.discussion).toEqual({
      prompt:
        'Think of a rule at school or at home.\n\nWhen, if ever, is it fair to break it? Give one example.\n\nReply to two classmates.',
    });
  });

  it('never reads a student post or name', () => {
    const text = JSON.stringify(readSchoologyDiscussion(doc(FIXTURE)));
    expect(text).not.toContain('danger');
    expect(text).not.toContain('Sample');
  });

  it('sends nothing when the prompt box also holds the posts', () => {
    const read = readSchoologyDiscussion(
      doc(
        '<div class="discussion-content"><div class="s-rte"><p>Why?</p></div><div id="s_comments"><div class="s-rte">post</div></div></div>'
      )
    );
    expect(read.ok).toBe(false);
  });

  it('never guesses rich text, which a post can use too', () => {
    const read = readSchoologyDiscussion(
      doc(
        '<p>Why?</p><div class="reply"><div class="s-rte">a student post</div></div>'
      )
    );
    expect(read).toEqual({
      ok: false,
      reason: 'No discussion prompt was found.',
    });
  });

  it('fails when only posts are on the page', () => {
    expect(
      readSchoologyDiscussion(
        doc('<div id="s_comments"><div class="s-rte">post</div></div>')
      )
    ).toEqual({ ok: false, reason: 'No discussion prompt was found.' });
  });
});

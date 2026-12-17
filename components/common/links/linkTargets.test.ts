import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from '@/utils/security';
import {
  applyTargetToAnchor,
  normalizeUrl,
  splitLinkedText,
  targetFromAnchor,
  widgetItemId,
} from './linkTargets';

describe('normalizeUrl', () => {
  it('adds https to a bare address', () => {
    expect(normalizeUrl('example.com/page')).toBe('https://example.com/page');
  });
  it('keeps http and https', () => {
    expect(normalizeUrl(' http://a.org ')).toBe('http://a.org/');
  });
  it('refuses other schemes and non-addresses', () => {
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUrl('data:text/html,hi')).toBeNull();
    expect(normalizeUrl('hello world')).toBeNull();
    expect(normalizeUrl('word')).toBeNull();
    expect(normalizeUrl('')).toBeNull();
  });
});

describe('splitLinkedText', () => {
  const url = { kind: 'url', url: 'https://a.org/' } as const;
  const quiz = {
    kind: 'widget',
    widgetType: 'quiz',
    itemId: 'q1',
    itemTitle: 'Fractions',
  } as const;

  it('returns the text alone without links', () => {
    expect(splitLinkedText('Read', undefined)).toEqual([{ text: 'Read' }]);
  });

  it('links the first place each phrase appears', () => {
    expect(
      splitLinkedText('Read the article then take the quiz', [
        { text: 'quiz', target: quiz },
        { text: 'article', target: url },
      ])
    ).toEqual([
      { text: 'Read the ' },
      { text: 'article', target: url },
      { text: ' then take the ' },
      { text: 'quiz', target: quiz },
    ]);
  });

  it('skips a phrase that is gone and never overlaps links', () => {
    expect(
      splitLinkedText('abc abc', [
        { text: 'abc', target: url },
        { text: 'abc', target: quiz },
        { text: 'zzz', target: url },
      ])
    ).toEqual([
      { text: 'abc', target: url },
      { text: ' ' },
      { text: 'abc', target: quiz },
    ]);
  });
});

describe('note anchors', () => {
  it('round-trips a widget item link through the note sanitizer', () => {
    const a = document.createElement('a');
    a.textContent = 'quiz';
    applyTargetToAnchor(a, {
      kind: 'widget',
      widgetType: 'quiz',
      itemId: 'q1',
      itemTitle: 'Fractions',
    });
    const host = document.createElement('div');
    host.innerHTML = sanitizeHtml(`<div>Take the ${a.outerHTML}</div>`);
    const kept = host.querySelector('a') as Element;
    expect(kept).not.toBeNull();
    expect(targetFromAnchor(kept)).toEqual({
      kind: 'widget',
      widgetType: 'quiz',
      itemId: 'q1',
      itemTitle: 'Fractions',
    });
  });

  it('reads a web link and refuses a script link', () => {
    const host = document.createElement('div');
    host.innerHTML = sanitizeHtml(
      '<a href="https://a.org/x">ok</a><a href="javascript:alert(1)">bad</a>'
    );
    const [ok, bad] = host.querySelectorAll('a');
    expect(targetFromAnchor(ok)).toEqual({
      kind: 'url',
      url: 'https://a.org/x',
    });
    expect(targetFromAnchor(bad)).toBeNull();
  });
});

describe('widgetItemId', () => {
  it('reads string ids and Mini App objects', () => {
    expect(widgetItemId('quiz', { selectedQuizId: 'q1' })).toBe('q1');
    expect(widgetItemId('miniApp', { activeApp: { id: 'm1' } })).toBe('m1');
    expect(widgetItemId('clock', { selectedQuizId: 'q1' })).toBeNull();
  });
});

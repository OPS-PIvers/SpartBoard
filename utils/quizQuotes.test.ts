import { describe, it, expect } from 'vitest';
import {
  QUOTE_ATTR,
  QUOTE_TEXT_ATTR,
  buildQuoteNodes,
  cleanQuoteText,
  findPassageSource,
  isQuoteEdited,
} from './quizQuotes';

describe('cleanQuoteText', () => {
  it('joins PDF line breaks and hyphenated words into one line', () => {
    expect(
      cleanQuoteText('  the group that re-\nceived\ngroup   therapy ')
    ).toBe('the group that received group therapy');
  });
});

describe('isQuoteEdited', () => {
  it('treats whitespace-only differences as exact', () => {
    expect(isQuoteEdited('not  large', 'not large')).toBe(false);
  });

  it('flags trimmed or changed words', () => {
    expect(isQuoteEdited('not ... large', 'not very large')).toBe(true);
  });
});

describe('buildQuoteNodes', () => {
  it('puts the quotation marks and trailing space outside the tracked span', () => {
    const host = document.createElement('p');
    host.append(
      ...buildQuoteNodes(document, { stimulusId: 's1', text: 'not large' })
    );
    expect(host.innerHTML).toBe(
      `“<span ${QUOTE_ATTR}="s1" ${QUOTE_TEXT_ATTR}="not large">not large</span>”&nbsp;`
    );
  });
});

describe('findPassageSource', () => {
  const page = () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<div data-stimulus-id="pdf1" data-stimulus-quotable="true"><span>the group that re-</span><br><span>ceived group</span></div>' +
      '<div data-stimulus-id="img1"><span>caption words</span></div>';
    return root;
  };

  it('finds PDF text copied across a line break and hyphen', () => {
    expect(findPassageSource('that re-\nceived  group', page())).toBe('pdf1');
  });

  it('ignores text from anywhere else', () => {
    expect(findPassageSource('caption words', page())).toBeNull();
    expect(findPassageSource('an essay from a website', page())).toBeNull();
    expect(findPassageSource('   ', page())).toBeNull();
  });
});

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { FlashcardCard } from '@/types';
import { TestMode } from './TestMode';

const cards: FlashcardCard[] = Array.from({ length: 6 }, (_, index) => ({
  id: `c${index}`,
  term: `term ${index}`,
  definition: `def ${index}`,
}));

describe('TestMode retake missed', () => {
  it('keeps four multiple-choice answers when one card was missed', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <TestMode
        cards={cards}
        round={1}
        showFirst="term"
        termLanguage="es-US"
        definitionLanguage="en-US"
        strict={false}
        testTypes={['mc']}
        testCount="all"
        dark={false}
        onRecordBatch={vi.fn()}
      />
    );
    const sections = Array.from(
      container.querySelectorAll<HTMLElement>('section[data-test-index]')
    );
    for (const [index, section] of sections.entries()) {
      const term = within(section).getByRole('heading').textContent ?? '';
      const right = term.replace('term', 'def');
      const options = within(section).getAllByRole('button');
      const target = options.find((b) =>
        index === 0 ? b.textContent !== right : b.textContent === right
      );
      if (!target) throw new Error('no option');
      await user.click(target);
    }
    await user.click(screen.getByRole('button', { name: /submit/i }));
    await user.click(screen.getByRole('button', { name: /retake/i }));
    const retake = container.querySelector<HTMLElement>(
      'section[data-test-index="0"]'
    );
    if (!retake) throw new Error('no question');
    expect(within(retake).getAllByRole('button')).toHaveLength(4);
  });
});

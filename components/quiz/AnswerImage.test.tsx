import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnswerImage, AnswerImageReloadArea } from './AnswerImage';

const fail = (el: Element | null) => {
  if (!el) throw new Error('expected an image');
  fireEvent.error(el);
};

describe('AnswerImage reload', () => {
  afterEach(() => vi.useRealTimers());

  const failThrice = (container: HTMLElement, alt = 0) => {
    for (let i = 0; i < 3; i++) {
      fail(container.querySelectorAll('img')[alt] ?? null);
      act(() => {
        vi.advanceTimersByTime(5000);
      });
    }
  };

  it('retries quietly, then shows one Reload card for the question', () => {
    vi.useFakeTimers();
    const { container } = render(
      <AnswerImageReloadArea light>
        <AnswerImage src="https://example.com/a.png" />
        <AnswerImage src="https://example.com/b.png" />
      </AnswerImageReloadArea>
    );
    fail(container.querySelector('img'));
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    fail(container.querySelector('img'));
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    fail(container.querySelector('img'));
    expect(screen.getByRole('alert').textContent).toContain(
      "A picture didn't load."
    );
    expect(screen.getByTestId('answer-image-failed')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /reload/i }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(container.querySelectorAll('img')).toHaveLength(2);
  });

  it('counts every picture that failed', () => {
    vi.useFakeTimers();
    const { container } = render(
      <AnswerImageReloadArea light={false}>
        <AnswerImage src="https://example.com/a.png" />
        <AnswerImage src="https://example.com/b.png" />
      </AnswerImageReloadArea>
    );
    failThrice(container, 0);
    failThrice(container, 0);
    expect(screen.getByRole('alert').textContent).toContain(
      "2 pictures didn't load."
    );
  });

  it('still retries with no reload area around it', () => {
    vi.useFakeTimers();
    const { container } = render(
      <AnswerImage src="https://example.com/a.png" />
    );
    fail(container.querySelector('img'));
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(container.querySelector('img')).not.toBeNull();
  });
});

describe('AnswerImageReloadArea resetKey', () => {
  afterEach(() => vi.useRealTimers());
  it('clears the card when the question changes', () => {
    vi.useFakeTimers();
    const ui = (k: string, src: string) => (
      <AnswerImageReloadArea light resetKey={k}>
        <AnswerImage src={src} />
      </AnswerImageReloadArea>
    );
    const { container, rerender } = render(
      ui('q1', 'https://example.com/a.png')
    );
    for (let i = 0; i < 3; i++) {
      fail(container.querySelector('img'));
      act(() => {
        vi.advanceTimersByTime(5000);
      });
    }
    expect(screen.getByRole('alert')).toBeTruthy();
    rerender(ui('q2', 'https://example.com/b.png'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(container.querySelector('img')).not.toBeNull();
  });
});

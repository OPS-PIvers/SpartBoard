import { createRef } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import type { QuizPublicQuestion } from '@/types';
import { PreviousAnswerPanel } from '@/components/quiz/PreviousAnswerPanel';
import {
  WrittenResponseEditor,
  type WrittenResponseEditorHandle,
} from '@/components/quiz/WrittenResponseEditor';

const fib = {
  id: 'q1',
  type: 'FIB',
  text: 'The bottom number is the ____.',
  timeLimit: 0,
} as unknown as QuizPublicQuestion;

const renderPanel = (onCopy?: (answer: string) => void) => {
  render(
    <PreviousAnswerPanel
      question={fib}
      displayQuestion={fib}
      locale={undefined}
      previous={{ questionId: 'q1', answer: 'denominator' }}
      showMarks={false}
      light
      onCopy={onCopy}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /show past attempts/i }));
};

describe('PreviousAnswerPanel copy', () => {
  it('copies the last answer when the teacher allows it', () => {
    const onCopy = vi.fn();
    renderPanel(onCopy);
    fireEvent.click(screen.getByRole('button', { name: /copy to my answer/i }));
    expect(onCopy).toHaveBeenCalledWith('denominator');
  });

  it('has no copy button otherwise', () => {
    renderPanel();
    expect(
      screen.queryByRole('button', { name: /copy to my answer/i })
    ).toBeNull();
  });
});

describe('WrittenResponseEditor appendResponse', () => {
  it('adds the earlier response after the current writing', () => {
    const onChange = vi.fn();
    const ref = createRef<WrittenResponseEditorHandle>();
    render(
      <WrittenResponseEditor
        questionKey="q"
        value="<p>New start.</p>"
        onChange={onChange}
        ref={ref}
      />
    );
    act(() =>
      ref.current?.appendResponse(
        '<p>Old <strong>answer</strong>.</p><script>alert(1)</script>'
      )
    );
    const html = onChange.mock.calls.at(-1)?.[0] as string;
    expect(html).toContain('New start.');
    expect(html).toContain('<strong>answer</strong>');
    expect(html).not.toContain('script');
    expect(html.indexOf('New start.')).toBeLessThan(html.indexOf('Old'));
  });

  it('replaces an empty box and does nothing when disabled', () => {
    const onChange = vi.fn();
    const ref = createRef<WrittenResponseEditorHandle>();
    const { rerender } = render(
      <WrittenResponseEditor
        questionKey="q"
        value=""
        onChange={onChange}
        ref={ref}
      />
    );
    act(() => ref.current?.appendResponse('<p>Old answer.</p>'));
    expect(onChange.mock.calls.at(-1)?.[0]).toBe('<p>Old answer.</p>');
    onChange.mockClear();
    rerender(
      <WrittenResponseEditor
        questionKey="q"
        value=""
        onChange={onChange}
        ref={ref}
        disabled
      />
    );
    act(() => ref.current?.appendResponse('<p>More.</p>'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

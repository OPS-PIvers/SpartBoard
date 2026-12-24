import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WritingStudentShell } from './WritingStudentShell';

vi.mock('@/context/useDialog', () => ({ useDialog: () => ({}) }));

describe('WritingStudentShell prompt', () => {
  it('keeps the line breaks the teacher typed', () => {
    render(
      <WritingStudentShell
        session={{
          title: 'Essay',
          prompt: 'Read act one.\nWrite about Hamlet.',
        }}
        onDone={vi.fn()}
      />
    );
    const prompt = screen.getByText(/Read act one\./).closest('p');
    expect(prompt?.textContent).toBe('Read act one.\nWrite about Hamlet.');
    expect(prompt).toHaveClass('whitespace-pre-line');
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WritingStudentShell } from './WritingStudentShell';
import { WRITING_TEXT_SIZE_KEY } from './useWritingTextSize';

vi.mock('@/context/useDialog', () => ({ useDialog: () => ({}) }));

const mount = () =>
  render(
    <WritingStudentShell
      session={{ title: 'Essay', prompt: 'Write about Hamlet.' }}
      onDone={vi.fn()}
    />
  );

const smaller = () => screen.getByRole('button', { name: 'Smaller text' });
const larger = () => screen.getByRole('button', { name: 'Larger text' });
const textBase = (el: HTMLElement) =>
  el.closest<HTMLElement>('[style]')?.style.getPropertyValue('--text-base');

describe('WritingStudentShell text size', () => {
  afterEach(() => localStorage.clear());

  it('steps the text size and stops at each end', () => {
    mount();
    const prompt = screen.getByText(/Write about Hamlet/);
    expect(textBase(prompt)).toBe('1rem');
    expect(smaller()).toBeDisabled();

    fireEvent.click(larger());
    fireEvent.click(larger());
    fireEvent.click(larger());
    expect(textBase(prompt)).toBe('1.5rem');
    expect(larger()).toBeDisabled();

    fireEvent.click(smaller());
    expect(textBase(prompt)).toBe('1.25rem');
  });

  it('keeps the chosen size on this device', () => {
    const first = mount();
    fireEvent.click(larger());
    first.unmount();

    mount();
    expect(textBase(screen.getByText(/Write about Hamlet/))).toBe('1.125rem');
  });

  it('ignores a saved size it does not offer', () => {
    localStorage.setItem(WRITING_TEXT_SIZE_KEY, '9');
    mount();
    expect(textBase(screen.getByText(/Write about Hamlet/))).toBe('1rem');
  });
});

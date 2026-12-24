import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, renderHook } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useStudentTabTitle } from '@/hooks/useStudentTabTitle';
import { FileField } from '@/components/activityWall/submission/ContentFields';

beforeEach(() => {
  document.title = 'SpartBoard';
});

describe('student tab title', () => {
  it('names the screen, follows changes and resets on leave', () => {
    const view = renderHook(({ name }) => useStudentTabTitle(name), {
      initialProps: { name: 'Cells' },
    });
    expect(document.title).toBe('Cells · SpartBoard');
    view.rerender({ name: 'Join Quiz' });
    expect(document.title).toBe('Join Quiz · SpartBoard');
    view.unmount();
    expect(document.title).toBe('SpartBoard');
  });

  it('leaves the app name when the screen has no name to show', () => {
    renderHook(() => useStudentTabTitle(undefined));
    expect(document.title).toBe('SpartBoard');
  });
});

describe('Activity Wall file picker', () => {
  it('rings the upload area while its hidden input has keyboard focus', () => {
    const { container } = render(
      <FileField
        type="photo"
        file={null}
        previewUrl={null}
        onSelect={vi.fn()}
      />
    );
    expect(container.querySelector('label')).toHaveClass(
      'has-[input:focus-visible]:ring-2'
    );
  });
});

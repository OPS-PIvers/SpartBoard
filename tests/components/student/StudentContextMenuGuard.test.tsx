import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';

const grammarlyState = vi.hoisted(() => ({
  enabled: false,
  loaded: true,
  exists: true,
}));
vi.mock('@/hooks/useStudentContextMenuBlock', () => ({
  useStudentGrammarlyBlock: () => grammarlyState,
}));

import {
  NO_CALLOUT_CLASS,
  StudentContextMenuGuard,
} from '@/components/student/StudentContextMenuGuard';

const rightClick = (target: Element): boolean =>
  target.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  );

describe('StudentContextMenuGuard', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/quiz/abc');
  });
  afterEach(() => {
    grammarlyState.enabled = false;
    grammarlyState.exists = true;
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/');
  });

  it('blocks the menu, including in text boxes, without touching Grammarly', () => {
    const box = document.createElement('input');
    document.body.appendChild(box);
    const { unmount } = render(<StudentContextMenuGuard />);

    expect(rightClick(box)).toBe(false);
    expect(document.documentElement).toHaveClass(NO_CALLOUT_CLASS);
    expect(box).not.toHaveAttribute('data-gramm');

    unmount();
    expect(rightClick(box)).toBe(true);
    expect(document.documentElement).not.toHaveClass(NO_CALLOUT_CLASS);
  });

  it('opts every field out of Grammarly on its own switch, then clears it', async () => {
    grammarlyState.enabled = true;
    const before = document.createElement('input');
    const plain = document.createElement('div');
    document.body.append(before, plain);
    const { unmount } = render(<StudentContextMenuGuard />);

    const later = document.createElement('div');
    later.innerHTML = '<textarea></textarea><div contenteditable="true"></div>';
    await act(async () => {
      document.body.appendChild(later);
      plain.setAttribute('contenteditable', 'true');
      await Promise.resolve();
    });

    const textarea = later.querySelector('textarea');
    const editable = later.querySelector('[contenteditable]');
    if (!textarea || !editable) throw new Error('fixture missing');
    for (const el of [document.body, before, plain, textarea, editable]) {
      expect(el).toHaveAttribute('data-gramm', 'false');
      expect(el).toHaveAttribute('data-gramm_editor', 'false');
      expect(el).toHaveAttribute('data-enable-grammarly', 'false');
      expect(el).toHaveAttribute('data-lt-active', 'false');
    }

    unmount();
    for (const el of [document.body, before, plain, textarea, editable]) {
      expect(el).not.toHaveAttribute('data-gramm');
    }
  });

  it('opts out of Grammarly until the Grammarly switch is saved', () => {
    grammarlyState.exists = false;
    const box = document.createElement('textarea');
    document.body.appendChild(box);
    render(<StudentContextMenuGuard />);
    expect(box).toHaveAttribute('data-gramm', 'false');
  });

  it('never blocks on teacher pages', () => {
    grammarlyState.enabled = true;
    window.history.replaceState(null, '', '/');
    render(<StudentContextMenuGuard />);
    expect(rightClick(document.body)).toBe(true);
    expect(document.body).not.toHaveAttribute('data-gramm');
  });
});

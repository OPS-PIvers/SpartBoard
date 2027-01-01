import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebTourEditorHost } from './WebTourEditorHost';

describe('WebTourEditorHost', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it.each([
    ['edit-web-tour=set_1', 'edit-web-tour=set_1'],
    ['edit-web-tour=set_1&step=s-2&x=1', 'edit-web-tour=set_1&step=s-2'],
  ])('forwards the old board link ?%s to the Web tours page', (from, to) => {
    const replace = vi.fn();
    window.history.replaceState(null, '', `/?${from}`);
    vi.stubGlobal('location', {
      href: window.location.href,
      origin: window.location.origin,
      replace,
    });
    render(<WebTourEditorHost />);
    expect(replace).toHaveBeenCalledWith(
      `${window.location.origin}/web-tours?${to}`
    );
  });
});

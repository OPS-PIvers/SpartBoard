import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EmbedConfig } from '@/types';
import { renderOnBoard } from '@/tests/testHelpers/faceEditBoard';
import { EmbedWidget } from './Widget';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => false, selectedBuildings: [] }),
}));
vi.mock('./hooks/useEmbedConfig', () => ({
  useEmbedConfig: () => ({ config: undefined }),
}));

const show = (config: Partial<EmbedConfig>, options = {}) =>
  renderOnBoard<Partial<EmbedConfig>>(
    EmbedWidget,
    { type: 'embed', config },
    { selected: false, ...options }
  );
const box = () => screen.getByRole('textbox', { name: 'Paste a link' });

describe('Embed edited on the widget', () => {
  it('saves a pasted link and then offers to edit it', () => {
    const board = show({ mode: 'url', url: '' });
    fireEvent.change(box(), { target: { value: 'example.com/page' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
    expect(board.config()).toMatchObject({
      mode: 'url',
      url: 'https://example.com/page',
      isEmbeddable: true,
    });
    const wrapper = board.container.querySelector('[data-widget-id="w1"]');
    if (wrapper) fireEvent.pointerEnter(wrapper);
    fireEvent.click(screen.getByRole('button', { name: 'Edit link' }));
    fireEvent.change(screen.getByLabelText('URL'), {
      target: { value: 'https://example.org' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(board.config().url).toBe('https://example.org');
  });

  it('says when the text is not a link', () => {
    const board = show({ mode: 'url', url: '' });
    fireEvent.change(box(), { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
    expect(screen.getByText('Enter a valid URL.')).toBeVisible();
    expect(board.updateWidget).not.toHaveBeenCalled();
  });

  it.each([
    [{ mode: 'code', html: '' } as const, {}],
    [{ mode: 'url', url: '' } as const, { flag: false }],
    [{ mode: 'url', url: '' } as const, { readOnly: true }],
  ])('has no paste box for %j with %j', (config, options) => {
    show(config, options);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

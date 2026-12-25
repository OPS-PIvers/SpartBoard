import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Plc } from '@/types';
import { PlcAddDocModal } from '@/components/plc/docs/PlcAddDocModal';

const createDoc = vi.hoisted(() => vi.fn(() => Promise.resolve('d1')));
vi.mock('@/hooks/usePlcDocs', () => ({ usePlcDocs: () => ({ createDoc }) }));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));

const ERROR = 'Paste a Google Docs, Sheets, Slides or Drive link.';
const link = 'https://docs.google.com/document/d/1abc/edit';

const type = (url: string) =>
  fireEvent.change(screen.getByLabelText('Link'), { target: { value: url } });
const add = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Add doc' }));

describe('PlcAddDocModal', () => {
  beforeEach(() => {
    createDoc.mockClear();
    render(
      <PlcAddDocModal
        plc={{ id: 'p1', name: 'Math 6' } as Plc}
        onClose={vi.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Pacing guide' },
    });
  });

  it('refuses text that is not a Google link and says what to paste', () => {
    type('hello there');
    add();
    expect(createDoc).not.toHaveBeenCalled();
    expect(screen.getByText(ERROR)).toBeInTheDocument();
    type('hello');
    expect(screen.queryByText(ERROR)).toBeNull();
  });

  it('saves a Google link', async () => {
    type(link);
    add();
    await waitFor(() =>
      expect(createDoc).toHaveBeenCalledWith({
        title: 'Pacing guide',
        url: link,
      })
    );
  });
});

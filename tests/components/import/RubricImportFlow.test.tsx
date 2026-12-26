import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { RubricImportFlow } from '@/components/import/RubricImportFlow';
import { handlePreloadError } from '@/utils/chunkLoadError';

const FAILED =
  'Failed to fetch dynamically imported module: https://example.com/assets/rubricRead-old.js';

const renderFlow = () => {
  const props = { onCancel: vi.fn(), onSave: vi.fn(), onError: vi.fn() };
  render(
    <RubricImportFlow
      job={{ read: { file: new File(['%PDF'], 'essay.pdf') } }}
      {...props}
    />
  );
  return props;
};

afterEach(() => {
  vi.doUnmock('@/utils/import/rubricRead');
  vi.resetModules();
});

describe('RubricImportFlow', () => {
  it('loads the reader and shows the rubric it reads', async () => {
    vi.doMock('@/utils/import/rubricRead', () => ({
      readRubricWithAi: () =>
        Promise.resolve({
          rubric: { title: 'Essay rubric', criteria: [] },
          warnings: ['Check the levels.'],
        }),
    }));
    const { onError } = renderFlow();
    expect(await screen.findByText('Check the levels.')).toBeInTheDocument();
    expect(onError).not.toHaveBeenCalled();
  });

  it('keeps a message the reader wrote for the teacher', async () => {
    vi.doMock('@/utils/import/rubricRead', () => ({
      readRubricWithAi: () =>
        Promise.reject(
          new Error('That file is over 8 MB. Try a smaller file.')
        ),
    }));
    const { onError } = renderFlow();
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(
        'That file is over 8 MB. Try a smaller file.'
      )
    );
  });

  it('shows a plain message, with no page reload, when the reader is gone', async () => {
    const preloadError = new Event('vite:preloadError', { cancelable: true });
    vi.doMock('@/utils/import/rubricRead', () => {
      handlePreloadError(preloadError);
      throw new TypeError(FAILED);
    });
    const { onError, onCancel } = renderFlow();
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError).toHaveBeenCalledWith('Failed to import rubric.');
    expect(preloadError.defaultPrevented).toBe(false);
    expect(onCancel).toHaveBeenCalled();
  });
});

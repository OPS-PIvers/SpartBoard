// A figure used by both the sheet hook and the test-paper hook is read from Drive once.
import React from 'react';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaperSheetStimulus, QuizStimulus } from '@/types';

const getDriveFileAsBlob = vi.fn(() =>
  Promise.resolve({ blob: new Blob(['x'], { type: 'image/png' }) })
);
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: {}, getDriveFileAsBlob }),
}));

import { usePaperSheetStimulusImages } from '@/hooks/usePaperSheetStimulusImages';
import { usePaperTestStimulusFiles } from '@/hooks/usePaperTestStimulusFiles';
import { clearSharedStimulusBlobs } from '@/utils/paperSheetStimulusImages';

const sheet: PaperSheetStimulus[] = [
  { id: 'fig', label: 'Graph', source: 'image', driveFileId: 'drive-fig' },
];
const test = [
  { id: 'fig', type: 'image', label: 'Graph', driveFileId: 'drive-fig' },
] as unknown as QuizStimulus[];

const Probe: React.FC = () => {
  const a = usePaperSheetStimulusImages(sheet);
  const b = usePaperTestStimulusFiles(test);
  return (
    <div data-testid="done">{!a.loading && !b.loading ? 'done' : 'wait'}</div>
  );
};

describe('shared stimulus fetch', () => {
  beforeEach(() => {
    clearSharedStimulusBlobs();
    getDriveFileAsBlob.mockClear();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:stub'),
      revokeObjectURL: vi.fn(),
    });
  });

  it('reads one image from Drive once for both hooks', async () => {
    const { findByText } = render(<Probe />);
    await findByText('done', {}, { timeout: 3000 });
    expect(getDriveFileAsBlob).toHaveBeenCalledTimes(1);
  });
});

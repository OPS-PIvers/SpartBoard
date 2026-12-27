/* eslint-disable @typescript-eslint/require-await -- act() is typed to
   accept an async callback; passing synchronous bodies is idiomatic for
   dispatching events that trigger React state updates. */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react';
import type { GuidedLearningSet } from '@/types';

const generateGuidedLearningMock = vi.fn();
const storageUpload = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    url: 'https://example/img.png',
    storagePath: 'users/teacher-1/hotspot_images/1-img.png',
    thumbnailUrl: 'https://example/thumb.webp',
  })
);

vi.mock('@/utils/ai', () => ({
  generateGuidedLearning: (
    images: unknown,
    prompt?: string
  ): Promise<unknown> =>
    generateGuidedLearningMock(images, prompt) as Promise<unknown>,
  buildPromptWithFileContext: (prompt: string) => prompt,
}));

vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({
    uploading: false,
    uploadGuidedLearningImage: storageUpload,
  }),
}));

vi.mock('@/utils/guidedLearningMedia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/guidedLearningMedia')>()),
  prepareImageForUpload: (file: File) => Promise.resolve(file),
}));

vi.mock('@/utils/fileEncoding', () => ({
  blobToBase64: vi.fn().mockResolvedValue('base64data'),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1' },
    canAccessFeature: () => false,
  }),
}));

vi.mock('@/components/common/DriveFileAttachment', () => ({
  DriveFileAttachment: () => null,
}));

import { GuidedLearningAIGenerator } from '@/components/widgets/GuidedLearning/components/GuidedLearningAIGenerator';

async function seedOneImage() {
  const file = new File(['fake-image-bytes'], 'diagram.png', {
    type: 'image/png',
  });
  const input = document.querySelector(
    'input[type="file"]'
  ) as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
  await waitFor(() => {
    expect(screen.getByText(/1 image/i)).toBeInTheDocument();
  });
}

describe('GuidedLearningAIGenerator — generate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    generateGuidedLearningMock.mockResolvedValue({
      suggestedTitle: 'Photosynthesis',
      suggestedMode: 'structured',
      steps: [
        {
          id: 'step-1',
          xPct: 10,
          yPct: 20,
          interactionType: 'text-popover',
          imageIndex: 0,
          showOverlay: 'popover',
        },
      ],
    });
  });

  it('calls onGenerated directly after generating', async () => {
    const onGenerated = vi.fn<(set: GuidedLearningSet) => void>();
    const onClose = vi.fn();
    render(
      <GuidedLearningAIGenerator
        mediaHome="storage"
        onClose={onClose}
        onGenerated={onGenerated}
      />
    );

    await seedOneImage();

    const draftButton = screen.getByRole('button', { name: /draft with ai/i });
    await act(async () => {
      fireEvent.click(draftButton);
    });

    await waitFor(() => {
      expect(onGenerated).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(storageUpload.mock.calls[0][3]).toBe('storage');
    expect(onGenerated.mock.calls[0][0].isBuilding).toBe(true);
    expect(onGenerated.mock.calls[0][0].slideThumbnails).toEqual({
      'https://example/img.png': 'https://example/thumb.webp',
    });
  });
});

describe('GuidedLearningAIGenerator — failed draft', () => {
  it('shows the error outside the scroll area, next to the button', async () => {
    vi.clearAllMocks();
    generateGuidedLearningMock.mockRejectedValue(
      new Error("AI couldn't draft these steps. Try again in a few minutes.")
    );
    const { container } = render(
      <GuidedLearningAIGenerator
        mediaHome="drive"
        onClose={vi.fn()}
        onGenerated={vi.fn()}
      />
    );
    await seedOneImage();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /draft with ai/i }));
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      "AI couldn't draft these steps. Try again in a few minutes."
    );
    expect(container.querySelector('.overflow-y-auto')).not.toBeNull();
    expect(alert.closest('.overflow-y-auto')).toBeNull();
  });
});

describe('GuidedLearningAIGenerator — media home', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    generateGuidedLearningMock.mockResolvedValue({
      suggestedTitle: 'Drafted',
      suggestedMode: 'structured',
      steps: [],
    });
  });

  it('uploads to Drive for a personal set and drafts a personal set', async () => {
    const onGenerated = vi.fn<(set: GuidedLearningSet) => void>();
    render(
      <GuidedLearningAIGenerator
        mediaHome="drive"
        onClose={vi.fn()}
        onGenerated={onGenerated}
      />
    );
    await seedOneImage();
    expect(storageUpload.mock.calls[0][3]).toBe('drive');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /draft with ai/i }));
    });
    await waitFor(() => expect(onGenerated).toHaveBeenCalledTimes(1));
    expect(onGenerated.mock.calls[0][0].isBuilding).toBeUndefined();
  });
});

describe('GuidedLearningAIGenerator — cqmin scaling', () => {
  it('sizes text and icons with cqmin source, never cqh/cqw', () => {
    const source = readFileSync(
      resolve(
        __dirname,
        '../../../components/widgets/GuidedLearning/components/GuidedLearningAIGenerator.tsx'
      ),
      'utf8'
    );
    const cqminMatches = source.match(/cqmin/g) ?? [];
    expect(cqminMatches.length).toBeGreaterThan(20);
    expect(source).not.toMatch(/\bcqh\b/);
    expect(source).not.toMatch(/\bcqw\b/);
    expect(source).toMatch(/clamp\(10px, 4cqmin, 11px\)/);
  });
});

describe('GuidedLearningAIGenerator — overlapping adds', () => {
  it('stays within ten images when a second batch lands mid-upload', async () => {
    vi.clearAllMocks();
    const release: (() => void)[] = [];
    storageUpload.mockImplementation(
      () =>
        new Promise((done) =>
          release.push(() => done({ url: `https://example/${release.length}` }))
        )
    );
    render(
      <GuidedLearningAIGenerator
        mediaHome="drive"
        onClose={vi.fn()}
        onGenerated={vi.fn()}
      />
    );
    const batch = () =>
      Array.from(
        { length: 8 },
        (_, i) => new File(['x'], `p${i}.png`, { type: 'image/png' })
      );
    const drop = () =>
      fireEvent.drop(screen.getByRole('dialog', { name: 'Draft with AI' }), {
        dataTransfer: { files: batch() },
      });
    await act(async () => {
      drop();
    });
    await act(async () => {
      drop();
    });
    expect(storageUpload).toHaveBeenCalledTimes(10);
    await act(async () => {
      release.slice(0, 8).forEach((done) => done());
    });
    expect(screen.getByText('Uploading images…')).toBeInTheDocument();
    await act(async () => {
      release.slice(8).forEach((done) => done());
    });
    expect(screen.getByText('10 images')).toBeInTheDocument();
    expect(screen.queryByText('Uploading images…')).not.toBeInTheDocument();
  });
});

describe('GuidedLearningAIGenerator — freed image slots', () => {
  const files = (count: number) =>
    Array.from(
      { length: count },
      (_, i) => new File(['x'], `p${i}.png`, { type: 'image/png' })
    );
  const drop = async (count: number) => {
    await act(async () => {
      fireEvent.drop(screen.getByRole('dialog', { name: 'Draft with AI' }), {
        dataTransfer: { files: files(count) },
      });
    });
  };
  const renderGenerator = () => {
    vi.clearAllMocks();
    storageUpload.mockImplementation(() =>
      Promise.resolve({ url: `https://example/${Math.random()}` })
    );
    render(
      <GuidedLearningAIGenerator
        mediaHome="drive"
        onClose={vi.fn()}
        onGenerated={vi.fn()}
      />
    );
  };

  it('takes a new picture after one is removed', async () => {
    renderGenerator();
    await drop(10);
    await act(async () => {
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Remove image' })[0]
      );
    });
    await drop(1);
    expect(screen.getByText('10 images')).toBeInTheDocument();
  });

  it('frees the slots of a batch that failed to upload', async () => {
    renderGenerator();
    storageUpload.mockRejectedValueOnce(new Error('offline'));
    await drop(10);
    await drop(10);
    expect(screen.getByText('10 images')).toBeInTheDocument();
  });
});

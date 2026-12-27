import { useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GuidedLearningStep } from '@/types';
import { StudioStepFields } from './StudioStepFields';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1' }, canAccessFeature: () => false }),
}));
const upload = vi.hoisted(() => ({
  finish: null as
    null | ((asset: { url: string; storagePath: string }) => void),
}));
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({
    uploadGuidedLearningMedia: () =>
      new Promise((resolve) => {
        upload.finish = resolve;
      }),
  }),
}));

describe('StudioStepFields media upload', () => {
  it('keeps a change made to the step while the file uploaded', async () => {
    let saved = {
      id: 's1',
      interactionType: 'video',
      label: 'Old title',
    } as unknown as GuidedLearningStep;
    let edit: (patch: Partial<GuidedLearningStep>) => void = () => undefined;
    const Host = () => {
      const [step, setStep] = useState(saved);
      edit = (patch) => setStep((prev) => (saved = { ...prev, ...patch }));
      return (
        <StudioStepFields
          step={step}
          slideCount={1}
          onChange={(next) => {
            saved = next;
            setStep(next);
          }}
        />
      );
    };
    const { container } = render(<Host />);
    const input = container.querySelector('input[type="file"]');
    fireEvent.change(input as HTMLInputElement, {
      target: { files: [new File(['x'], 'a.mp4', { type: 'video/mp4' })] },
    });
    await waitFor(() => expect(upload.finish).not.toBeNull());
    act(() => edit({ label: 'New title' }));
    await act(async () => {
      upload.finish?.({ url: 'https://x/v.mp4', storagePath: 'v' });
      await Promise.resolve();
    });
    expect(screen.getByDisplayValue('https://x/v.mp4')).toBeTruthy();
    expect(saved).toMatchObject({
      label: 'New title',
      videoUrl: 'https://x/v.mp4',
    });
  });
});

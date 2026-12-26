import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstructionalRoutine } from '@/config/instructionalRoutines';
import { LibraryManager } from './LibraryManager';

const mocks = vi.hoisted(() => ({
  generate: vi.fn(),
  uploadSticker: vi.fn(),
  uploadDisplayImage: vi.fn(),
  addToast: vi.fn(),
  pickers: new Map<string, (file: File) => Promise<void>>(),
}));

vi.mock('firebase/functions', () => ({
  httpsCallable: () => mocks.generate,
}));
vi.mock('@/config/firebase', () => ({ functions: {} }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'admin-1' } }),
}));
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({
    uploadSticker: mocks.uploadSticker,
    uploadDisplayImage: mocks.uploadDisplayImage,
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showPrompt: vi.fn().mockResolvedValue('a routine') }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mocks.addToast, removeToast: vi.fn() }),
}));
vi.mock('./IconPicker', () => ({ IconPicker: () => null }));
vi.mock('@/components/common/imagePicker/ImagePicker', () => ({
  ImagePicker: ({
    tourScope,
    upload,
    onChange,
    buttonContent,
  }: {
    tourScope: { field: string };
    upload: (file: File) => Promise<string>;
    onChange: (url: string) => void;
    buttonContent: (busy: boolean) => React.ReactNode;
  }) => {
    mocks.pickers.set(tourScope.field, async (file) =>
      onChange(await upload(file))
    );
    return <span>{buttonContent(false)}</span>;
  },
}));

const routine = {
  id: 'r1',
  name: 'Old name',
  grades: 'K-2',
  icon: 'Zap',
  color: 'blue',
  steps: [{ text: 'One' }, { text: 'Two' }, { text: 'Three' }],
} as unknown as InstructionalRoutine;

let latest: InstructionalRoutine;

const Harness = () => {
  const [value, setValue] = useState(routine);
  return (
    <LibraryManager
      routine={value}
      onChange={(next) => {
        latest = next;
        setValue(next);
      }}
      onSave={vi.fn()}
      onCancel={vi.fn()}
    />
  );
};

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

describe('LibraryManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.pickers.clear();
  });

  it('keeps edits made while Draft with AI is working', async () => {
    const reply = deferred<{ data: Partial<InstructionalRoutine> }>();
    mocks.generate.mockReturnValue(reply.promise);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /Draft with AI/ }));
    await waitFor(() => expect(mocks.generate).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText('Color'), {
      target: { value: 'red' },
    });
    fireEvent.change(screen.getAllByPlaceholderText('Instruction text...')[0], {
      target: { value: 'My own step' },
    });

    await act(async () => {
      reply.resolve({
        data: { name: 'Drafted', steps: [{ text: 'AI step' }] },
      });
      await reply.promise;
    });

    expect(latest.name).toBe('Drafted');
    expect(latest.color).toBe('red');
    expect(latest.steps.map((s) => s.text)).toEqual([
      'My own step',
      'Two',
      'Three',
    ]);
    expect(mocks.addToast).toHaveBeenCalledWith(
      'Your step edits were kept. Run Draft with AI again to replace the steps.',
      'info'
    );
  });

  it('puts a late upload on the step it was picked for', async () => {
    const upload = deferred<string>();
    mocks.uploadDisplayImage.mockReturnValue(upload.promise);
    render(<Harness />);
    let done: Promise<void> | undefined;
    act(() => {
      done = mocks.pickers.get('step-3-display')?.(new File(['x'], 'x.png'));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove step 1' }));

    await act(async () => {
      upload.resolve('https://example.com/pic.png');
      await done;
    });

    expect(latest.steps).toEqual([
      { text: 'Two' },
      { text: 'Three', imageUrl: 'https://example.com/pic.png' },
    ]);
  });
});

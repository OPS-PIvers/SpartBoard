import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import type { GuidedLearningSet } from '@/types';
import { RecordingSession } from './RecordingSession';
import type { NameMatcher } from './redaction';
import type { TourRecording } from './useTourCapture';
import type { UnmappedQueueEntry } from '@/components/tours/anchorQueue';
import type { TourEditRequest } from '@/components/tours/editor/tourEditStore';
import { HELP_CENTER_OPEN_EVENT } from '@/components/tours/tourState';
import { takeFiledHelpItem } from '@/components/tours/helpCenterReturn';

const h = vi.hoisted(() => ({
  confirm: vi.fn(() => Promise.resolve(true)),
  upload: vi.fn(),
  save: vi.fn(),
  draft: vi.fn(),
  matcher: null as NameMatcher | null,
  recording: null as TourRecording | null,
  enqueue: vi.fn(),
  edits: [] as string[],
  editRequests: [] as TourEditRequest[],
  aiAllowed: true,
  orgId: null as string | null,
  createItem: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'admin-1', email: 'admin@school.org' },
    canAccessFeature: () => h.aiAllowed,
    roleId: 'admin',
    orgId: h.orgId,
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showConfirm: (...a: unknown[]) =>
      (h.confirm as (...x: unknown[]) => Promise<boolean>)(...a),
  }),
}));
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({ uploadGuidedLearningImage: h.upload }),
}));
vi.mock('@/hooks/useGuidedLearning', () => ({
  useGuidedLearning: () => ({ saveBuildingSet: h.save }),
}));
vi.mock('@/utils/guidedLearningMedia', () => ({
  prepareImageForUpload: (file: File) => Promise.resolve(file),
}));
vi.mock('./draftStepText', () => ({ draftRecordedStepText: h.draft }));
vi.mock('@/components/tours/anchorQueueStore', () => ({
  enqueueUnmappedAnchors: h.enqueue,
}));
vi.mock('./TourRecorder', () => ({
  TourRecorder: (props: {
    matcher: NameMatcher | null;
    onFinish: (r: TourRecording) => void;
  }) => {
    h.matcher = props.matcher;
    return (
      <button
        type="button"
        onClick={() => h.recording && props.onFinish(h.recording)}
      >
        Stub finish
      </button>
    );
  },
}));
vi.mock('@/components/tours/editor/tourEditStore', () => ({
  requestEditTour: (req: TourEditRequest) => {
    h.edits.push(req.setId);
    h.editRequests.push(req);
  },
}));
vi.mock('@/utils/helpCenterItems', () => ({
  createHiddenHelpItem: h.createItem,
}));

const frames = [new Blob(['blurred one']), new Blob(['blurred two'])];

const dashboard = {
  addToast: (...args: unknown[]) => {
    h.toast(...args);
  },
  rosters: [
    {
      id: 'r1',
      name: 'Period 1',
      students: [
        { id: 's1', firstName: 'Alice', lastName: 'Nguyen', pin: '01' },
      ],
    },
    { id: 'r2', name: 'Period 2', students: [], loadError: 'Drive failed' },
  ],
  // A 12-widget board; the recording only touches the Timer.
  activeDashboard: {
    widgets: [
      'clock',
      'time-tool',
      'dice',
      'poll',
      'text',
      'checklist',
      'random',
      'drawing',
      'qr',
      'embed',
      'weather',
      'schedule',
    ].map((type) => ({ id: `w-${type}`, type })),
  },
} as unknown as DashboardContextValue;

const readText = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.readAsText(blob);
  });

// The recording ends and the saved tour opens in the board editor.
const expectEditorOpened = async (title: string, drafted: number) => {
  await waitFor(() => expect(h.edits).toHaveLength(1));
  const saved = h.save.mock.calls[0][0] as GuidedLearningSet;
  expect(h.edits[0]).toBe(saved.id);
  expect(saved.title).toBe(title);
  expect(saved.steps.filter((s) => s.aiDraft)).toHaveLength(drafted);
};

const renderSession = (
  onEnd = vi.fn(),
  origin: 'widget' | 'help-center' | 'subs' = 'widget'
) => {
  render(
    <DashboardContext.Provider value={dashboard}>
      <RecordingSession onEnd={onEnd} origin={origin} />
    </DashboardContext.Provider>
  );
  return onEnd;
};

beforeEach(() => {
  h.edits = [];
  h.editRequests = [];
  h.orgId = 'org-1';
  h.toast.mockReset();
  h.createItem.mockReset();
  h.createItem.mockImplementation((set: GuidedLearningSet) =>
    Promise.resolve({ id: `item-${set.id}`, setId: set.id })
  );
  h.upload.mockReset();
  h.upload.mockImplementation((_uid: string, file: File) =>
    Promise.resolve({
      url: `https://storage.example/${file.name}`,
      storagePath: `users/admin-1/hotspot_images/${file.name}`,
      thumbnailUrl: `https://storage.example/thumbs/${file.name}`,
    })
  );
  h.save.mockReset();
  h.save.mockResolvedValue(undefined);
  h.draft.mockReset();
  h.draft.mockResolvedValue([
    { label: 'Clock widget', text: 'Click the clock to add it.' },
    { label: '', text: '' },
  ]);
  h.enqueue.mockReset();
  h.enqueue.mockResolvedValue(undefined);
  h.matcher = null;
  h.recording = {
    frames,
    redactions: [[], []],
    steps: frames.map((_, i) => ({
      id: `step-${i}`,
      xPct: 50,
      yPct: 50,
      region: { shape: 'rect', wPct: 10, hPct: 10 },
      tour: {
        anchor: i === 0 ? 'sidebar.boards' : 'widget.settings-opener',
        action: 'click',
      },
      frameIndex: i,
      untagged: false,
      ...(i === 1 ? { widgetId: 'w-time-tool' } : {}),
    })),
  };
});

describe('RecordingSession', () => {
  it('says what is blurred, and which class lists could not be read, before recording', () => {
    renderSession();
    expect(
      screen.getByRole('dialog', { name: 'Record a live tour' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "1 class list didn't load, so its names can't be blurred automatically."
      )
    ).toBeInTheDocument();
  });

  it('blurs a class that loads after recording starts, such as a sub board opened mid-recording', () => {
    const empty = { ...dashboard, rosters: [] } as DashboardContextValue;
    const tree = (value: DashboardContextValue) => (
      <DashboardContext.Provider value={value}>
        <RecordingSession onEnd={vi.fn()} origin="subs" />
      </DashboardContext.Provider>
    );
    const { rerender } = render(tree(empty));
    fireEvent.change(screen.getByLabelText('What does this tour show?'), {
      target: { value: 'Open a board' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(h.matcher).toBeNull();
    rerender(tree(dashboard));
    expect(h.matcher?.test('alice nguyen')).toBe(true);
  });

  it('records with the roster names, then uploads only the reviewed frames and opens the editor', async () => {
    renderSession();
    fireEvent.change(screen.getByLabelText('What does this tour show?'), {
      target: { value: 'Add a clock' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(h.matcher?.test('alice nguyen')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Stub finish' }));
    expect(h.upload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Upload and open' }));
      await Promise.resolve();
    });

    const uploaded = await Promise.all(
      h.upload.mock.calls.map((call) => readText(call[1] as File))
    );
    expect(uploaded).toEqual(['blurred one', 'blurred two']);
    for (const call of h.upload.mock.calls) expect(call[3]).toBe('storage');
    expect(h.draft).toHaveBeenCalledWith(
      expect.objectContaining({ frames }),
      'Add a clock'
    );
    const saved = h.save.mock.calls[0][0] as GuidedLearningSet;
    expect(saved).toMatchObject({
      title: 'Add a clock',
      isBuilding: true,
      hasLiveTour: true,
      imageUrls: [],
      tourSetup: { widgets: ['time-tool'] },
    });
    expect(saved.steps.map((st) => st.tour?.thumbnail?.url)).toEqual([
      'https://storage.example/tour-step-1.png',
      'https://storage.example/tour-step-2.png',
    ]);
    expect(saved.imagePaths).toEqual([
      'users/admin-1/hotspot_images/tour-step-1.png',
      'users/admin-1/hotspot_images/tour-step-2.png',
    ]);
    expect(saved.steps[0]).toMatchObject({
      label: 'Clock widget',
      text: 'Click the clock to add it.',
      aiDraft: true,
    });
    expect(saved.steps[1].label).toBe('');
    expect(saved.steps[1].aiDraft).toBeUndefined();
    await expectEditorOpened('Add a clock', 1);
  });

  it('queues an untagged click after the set saves, with its fingerprint on the step', async () => {
    const recording = h.recording as TourRecording;
    recording.steps[1] = {
      ...recording.steps[1],
      tour: { anchor: '', action: 'click' },
      untagged: true,
      context: {
        suggestedId: 'button.start',
        role: 'button',
        name: 'start',
        widgetType: null,
        pathname: '/',
        nearestAnchor: null,
        ancestors: [{ tag: 'button' }],
        htmlExcerpt: '<button>Start</button>',
      },
    };
    renderSession();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stub finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Upload and open' }));
      await Promise.resolve();
    });
    await waitFor(() => expect(h.edits).toHaveLength(1));
    const saved = h.save.mock.calls[0][0] as GuidedLearningSet;
    const fingerprint = saved.steps[1].tour?.unmapped;
    expect(fingerprint).toMatch(/^[0-9a-f]{40}$/);
    expect(h.enqueue).toHaveBeenCalledTimes(1);
    const [setId, entries] = h.enqueue.mock.calls[0] as [
      string,
      UnmappedQueueEntry[],
    ];
    expect(setId).toBe(saved.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      fingerprint,
      occurrences: [{ setId: saved.id, stepId: 'step-1' }],
    });
    expect(entries[0].context.widgetType).toBe('time-tool');
  });

  it('still opens the editor when drafting the text fails', async () => {
    h.draft.mockRejectedValue(new Error('quota'));
    renderSession();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stub finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next frame' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Upload and open' }));
      await Promise.resolve();
    });
    await expectEditorOpened('Untitled tour', 0);
  });

  it('skips drafting the text while the Guided Learning AI switch is off', async () => {
    h.aiAllowed = false;
    try {
      renderSession();
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
      fireEvent.click(screen.getByRole('button', { name: 'Stub finish' }));
      fireEvent.click(screen.getByRole('button', { name: 'Next frame' }));
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Upload and open' })
        );
        await Promise.resolve();
      });
      await expectEditorOpened('Untitled tour', 0);
      expect(h.draft).not.toHaveBeenCalled();
    } finally {
      h.aiAllowed = true;
    }
  });

  const reachUpload = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stub finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next frame' }));
  };
  const clickAndSettle = async (name: string) => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name }));
      await Promise.resolve();
    });
  };

  it('retries an upload without re-sending the frames that already uploaded', async () => {
    h.upload
      .mockImplementationOnce((_uid: string, file: File) =>
        Promise.resolve({ url: `https://storage.example/${file.name}` })
      )
      .mockImplementationOnce(() => Promise.reject(new Error('network')));
    renderSession();
    reachUpload();
    await clickAndSettle('Upload and open');
    expect(
      await screen.findByText("Couldn't upload the frames. Try again.")
    ).toBeInTheDocument();
    expect(h.edits).toHaveLength(0);
    expect(h.upload).toHaveBeenCalledTimes(2);

    await clickAndSettle('Retry');
    await waitFor(() => expect(h.edits).toHaveLength(1));
    expect(h.upload).toHaveBeenCalledTimes(3);
    expect(await readText(h.upload.mock.calls[2][1] as File)).toBe(
      'blurred two'
    );
    const saved = h.save.mock.calls[0][0] as GuidedLearningSet;
    expect(saved.steps.map((st) => st.tour?.thumbnail?.url)).toEqual([
      'https://storage.example/tour-step-1.png',
      'https://storage.example/tour-step-2.png',
    ]);
  });

  it('opens the editor only after the first save succeeds, and Retry keeps the recording', async () => {
    h.save.mockRejectedValueOnce(new Error('offline'));
    renderSession();
    reachUpload();
    await clickAndSettle('Upload and open');
    expect(
      await screen.findByText(
        "Couldn't save the tour. Your recording is kept, so you can try again."
      )
    ).toBeInTheDocument();
    expect(h.edits).toHaveLength(0);
    expect(
      screen.getByRole('dialog', {
        name: 'Review your recording',
      })
    ).toBeInTheDocument();

    await clickAndSettle('Retry');
    await waitFor(() => expect(h.edits).toHaveLength(1));
    expect(h.save).toHaveBeenCalledTimes(2);
    expect(h.upload).toHaveBeenCalledTimes(2);
    expect(h.draft).toHaveBeenCalledTimes(1);
    const [first, second] = h.save.mock.calls.map(
      (c) => c[0] as GuidedLearningSet
    );
    expect(second.id).toBe(first.id);
  });

  it('uploads without a frame the author removed, and drops its steps', async () => {
    renderSession();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stub finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove frame' }));
    expect(screen.getByText('Frame 1 of 1')).toBeInTheDocument();
    await clickAndSettle('Upload and open');
    await waitFor(() => expect(h.edits).toHaveLength(1));

    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(await readText(h.upload.mock.calls[0][1] as File)).toBe(
      'blurred two'
    );
    const saved = h.save.mock.calls[0][0] as GuidedLearningSet;
    expect(saved.steps).toHaveLength(1);
    expect(saved.steps[0]).toMatchObject({
      id: 'step-1',
      tour: { thumbnail: { url: 'https://storage.example/tour-step-1.png' } },
    });
  });

  describe('Help Center filing (H1, H13)', () => {
    const finishAndUpload = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
      fireEvent.click(screen.getByRole('button', { name: 'Stub finish' }));
      fireEvent.click(screen.getByRole('button', { name: 'Next frame' }));
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Upload and open' })
        );
        await Promise.resolve();
      });
      await waitFor(() => expect(h.edits).toHaveLength(1));
      return h.save.mock.calls[0][0] as GuidedLearningSet;
    };

    it('never asks for the name check on a widget recording', async () => {
      h.confirm.mockClear();
      renderSession();
      await finishAndUpload();
      expect(h.confirm).not.toHaveBeenCalled();
    });

    it('files a widget recording as a hidden item for the author and carries the origin to the editor', async () => {
      renderSession();
      const saved = await finishAndUpload();
      expect(saved.helpCenter).toBe(true);
      expect(h.createItem).toHaveBeenCalledWith(
        expect.objectContaining({ id: saved.id }),
        {
          uid: 'admin-1',
          email: 'admin@school.org',
          orgId: 'org-1',
          isSuperAdmin: false,
        },
        {}
      );
      expect(h.editRequests[0]).toEqual({ setId: saved.id, origin: 'widget' });
      expect(takeFiledHelpItem(saved.id)).toBe(`item-${saved.id}`);
      expect(h.toast).not.toHaveBeenCalled();
    });

    it('files a /subs recording for substitutes and carries the origin to the editor', async () => {
      renderSession(vi.fn(), 'subs');
      const saved = await finishAndUpload();
      expect(h.createItem).toHaveBeenCalledWith(
        expect.objectContaining({ id: saved.id }),
        expect.objectContaining({ uid: 'admin-1' }),
        { audience: 'subs' }
      );
      expect(h.editRequests[0]).toEqual({ setId: saved.id, origin: 'subs' });
      takeFiledHelpItem(saved.id);
    });

    it('opens a View as student recording at review and files it for students', async () => {
      render(
        <DashboardContext.Provider value={dashboard}>
          <RecordingSession
            onEnd={vi.fn()}
            origin="students"
            handoff={h.recording as TourRecording}
          />
        </DashboardContext.Provider>
      );
      expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Next frame' }));
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Upload and open' })
        );
        await Promise.resolve();
      });
      await waitFor(() => expect(h.edits).toHaveLength(1));
      const saved = h.save.mock.calls[0][0] as GuidedLearningSet;
      expect(h.createItem).toHaveBeenCalledWith(
        expect.objectContaining({ id: saved.id }),
        expect.objectContaining({ uid: 'admin-1' }),
        { audience: 'students' }
      );
      expect(h.editRequests[0]).toEqual({
        setId: saved.id,
        origin: 'students',
      });
      takeFiledHelpItem(saved.id);
    });

    const renderStudent = () =>
      render(
        <DashboardContext.Provider value={dashboard}>
          <RecordingSession
            onEnd={vi.fn()}
            origin="students"
            handoff={h.recording as TourRecording}
          />
        </DashboardContext.Provider>
      );
    const clickUpload = () =>
      act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Upload and open' })
        );
        await Promise.resolve();
      });
    const NAME_CHECK =
      'Student names can show in these frames. Check that every name is blurred before you save.';

    it('saves a student recording once the admin confirms the names are blurred', async () => {
      h.confirm.mockClear();
      renderStudent();
      await clickUpload();
      expect(h.confirm).toHaveBeenCalledWith(
        NAME_CHECK,
        expect.objectContaining({ confirmLabel: 'Save', cancelLabel: 'Cancel' })
      );
      await waitFor(() => expect(h.save).toHaveBeenCalled());
    });

    it('does not save a student recording when the admin cancels the name check', async () => {
      h.confirm.mockClear();
      h.save.mockClear();
      h.confirm.mockResolvedValueOnce(false);
      renderStudent();
      await clickUpload();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(h.confirm).toHaveBeenCalledTimes(1);
      expect(h.save).not.toHaveBeenCalled();
      expect(h.upload).not.toHaveBeenCalled();
    });

    it('carries a Help Center start to the editor so Done goes back there', async () => {
      renderSession(vi.fn(), 'help-center');
      const saved = await finishAndUpload();
      expect(h.editRequests[0]).toEqual({
        setId: saved.id,
        origin: 'help-center',
      });
      takeFiledHelpItem(saved.id);
    });

    it('keeps the saved tour and says why when an org admin has no organization', async () => {
      h.orgId = null;
      renderSession();
      const saved = await finishAndUpload();
      expect(h.createItem).not.toHaveBeenCalled();
      expect(h.toast).toHaveBeenCalledWith(
        'The tour is saved, but you need an organization to add it to the Help Center.',
        'error'
      );
      expect(h.editRequests[0].setId).toBe(saved.id);
      expect(takeFiledHelpItem(saved.id)).toBeUndefined();
    });

    it('still opens the editor when filing the item fails', async () => {
      h.createItem.mockRejectedValue(new Error('denied'));
      renderSession();
      await finishAndUpload();
      expect(h.toast).toHaveBeenCalledWith(
        "The tour is saved, but it couldn't be added to the Help Center.",
        'error'
      );
    });

    it('goes back to the Help Center when a Help Center start is cancelled', () => {
      const opened = vi.fn();
      window.addEventListener(HELP_CENTER_OPEN_EVENT, opened);
      try {
        const onEnd = renderSession(vi.fn(), 'help-center');
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onEnd).toHaveBeenCalled();
        expect(opened).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener(HELP_CENTER_OPEN_EVENT, opened);
      }
    });

    it('ends on the board when a widget start is cancelled', () => {
      const opened = vi.fn();
      window.addEventListener(HELP_CENTER_OPEN_EVENT, opened);
      try {
        renderSession();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(opened).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener(HELP_CENTER_OPEN_EVENT, opened);
      }
    });
  });
});

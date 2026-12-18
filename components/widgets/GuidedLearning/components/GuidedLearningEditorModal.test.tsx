import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuidedLearningSet } from '@/types';
import { GuidedLearningEditorModal } from './GuidedLearningEditorModal';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'test-user', displayName: 'Test Teacher' },
    isAdmin: false,
    canAccessFeature: () => false,
  }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));

vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({
    uploading: false,
    uploadHotspotImage: vi.fn(),
    uploadGuidedLearningMedia: vi.fn(),
  }),
}));

const paneConfig = vi.hoisted(() => ({
  measure: null as {
    containerWidth: number;
    containerHeight: number;
    naturalDims: [string, { width: number; height: number }][];
  } | null,
}));
vi.mock('./GuidedLearningEditor', () => ({
  GuidedLearningEditorContextPane: ({
    state,
  }: {
    state: import('./useGuidedLearningEditorState').GuidedLearningEditorController;
  }) => {
    React.useEffect(() => {
      if (!paneConfig.measure) return;
      state.canvasMeasurementsRef.current = {
        containerWidth: paneConfig.measure.containerWidth,
        containerHeight: paneConfig.measure.containerHeight,
        naturalDims: new Map(paneConfig.measure.naturalDims),
      };
      state.notifyCanvasMeasured();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return <div data-testid="radii-v2">{String(state.spotlightRadiiV2)}</div>;
  },
  GuidedLearningEditorDetailPane: ({
    state,
  }: {
    state: import('./useGuidedLearningEditorState').GuidedLearningEditorController;
  }) => (
    <button
      onClick={() =>
        state.updateStep({ ...state.steps[0], spotlightRadius: 40 })
      }
    >
      Set Radius 40
    </button>
  ),
}));

const { showConfirmMock } = vi.hoisted(() => ({
  showConfirmMock: vi.fn(),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn().mockResolvedValue(undefined),
    showConfirm: showConfirmMock,
    showPrompt: vi.fn().mockResolvedValue(null),
  }),
}));

function buildSet(): GuidedLearningSet {
  return {
    id: 'set-1',
    title: 'Original Title',
    imageUrls: ['https://example.com/slide-1.png'],
    steps: [
      {
        id: 'step-1',
        xPct: 10,
        yPct: 20,
        imageIndex: 0,
        interactionType: 'text-popover',
        showOverlay: 'none',
        text: 'Step text',
      },
    ],
    mode: 'structured',
    createdAt: 1000,
    updatedAt: 2000,
  };
}

function renderModal(set: GuidedLearningSet) {
  const onClose = vi.fn();
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <GuidedLearningEditorModal
      isOpen
      set={set}
      meta={null}
      onClose={onClose}
      onSave={onSave}
    />
  );
  return { onClose, onSave };
}

const closeEditor = () =>
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Close' }).slice(-1)[0]
  );

const editTitleAndClose = (title = 'Edited Title') => {
  fireEvent.change(screen.getByLabelText('Title'), {
    target: { value: title },
  });
  closeEditor();
};

beforeEach(() => {
  showConfirmMock.mockReset().mockResolvedValue(false);
  paneConfig.measure = null;
});

describe('GuidedLearningEditorModal dirty state', () => {
  it('closes without writing when nothing was edited', async () => {
    const { onClose, onSave } = renderModal(buildSet());

    closeEditor();

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(showConfirmMock).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('closes after an edit without asking, writing it on the way out', async () => {
    const { onClose, onSave } = renderModal(buildSet());

    editTitleAndClose('Original Title!');

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(showConfirmMock).not.toHaveBeenCalled();
  });

  it('stays clean when an edit is reverted, so closing writes nothing', async () => {
    const { onClose, onSave } = renderModal(buildSet());
    const titleInput = screen.getByLabelText('Title');

    fireEvent.change(titleInput, { target: { value: 'Original Title!' } });
    fireEvent.change(titleInput, { target: { value: 'Original Title' } });
    closeEditor();

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('GuidedLearningEditorModal incomplete notice', () => {
  it('names the missing title while still autosaving', async () => {
    const { onSave } = renderModal({ ...buildSet(), title: '' });

    expect(
      screen.getByText('Not ready to use yet: Set title is required')
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'A' },
    });
    closeEditor();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(
      screen.queryByText('Not ready to use yet: Set title is required')
    ).toBeNull();
  });

  it('asks for a slide before a title, since nothing saves without one', () => {
    renderModal({ ...buildSet(), title: '', imageUrls: [] });
    expect(
      screen.getByText('Not ready to use yet: Add at least one slide')
    ).toBeInTheDocument();
  });
});

describe('GuidedLearningEditorModal save payload', () => {
  it('builds the saved set from the draft, omitting default-valued optional fields', async () => {
    const set = buildSet();
    const { onSave, onClose } = renderModal(set);

    editTitleAndClose();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const [saved, driveFileId] = onSave.mock.calls[0] as [
      GuidedLearningSet,
      string | undefined,
    ];
    expect(driveFileId).toBeUndefined();
    expect(Object.keys(saved).sort()).toEqual(
      [
        'createdAt',
        'description',
        'id',
        'imageUrls',
        'mode',
        'schemaVersion',
        'steps',
        'title',
        'updatedAt',
      ].sort()
    );
    expect(saved).toMatchObject({
      id: 'set-1',
      title: 'Edited Title',
      description: undefined,
      imageUrls: set.imageUrls,
      steps: set.steps,
      mode: 'structured',
      createdAt: 1000,
      schemaVersion: 3,
    });
    expect(typeof saved.updatedAt).toBe('number');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('converts legacy spotlight radii once at load and saves them without re-converting', async () => {
    paneConfig.measure = {
      containerWidth: 500,
      containerHeight: 500,
      naturalDims: [
        ['https://example.com/slide-1.png', { width: 200, height: 100 }],
      ],
    };
    const set = buildSet();
    set.steps = [
      {
        id: 'step-1',
        xPct: 10,
        yPct: 20,
        imageIndex: 0,
        interactionType: 'spotlight',
        showOverlay: 'none',
        spotlightRadius: 25,
      },
    ];
    const { onSave } = renderModal(set);

    await waitFor(() =>
      expect(screen.getByTestId('radii-v2')).toHaveTextContent('true')
    );
    editTitleAndClose();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [saved] = onSave.mock.calls[0] as [GuidedLearningSet];
    expect(saved.schemaVersion).toBe(3);
    expect(saved.steps[0].spotlightRadius).toBe(50);

    cleanup();
    const { onSave: onSaveAgain } = renderModal(saved);
    await waitFor(() =>
      expect(screen.getByTestId('radii-v2')).toHaveTextContent('true')
    );
    editTitleAndClose('Edited Again');
    await waitFor(() => expect(onSaveAgain).toHaveBeenCalledTimes(1));
    const [resaved] = onSaveAgain.mock.calls[0] as [GuidedLearningSet];
    expect(resaved.schemaVersion).toBe(3);
    expect(resaved.steps[0].spotlightRadius).toBe(50);
  });

  it('does not convert a radius edited after the load-time conversion', async () => {
    paneConfig.measure = {
      containerWidth: 500,
      containerHeight: 500,
      naturalDims: [
        ['https://example.com/slide-1.png', { width: 200, height: 100 }],
      ],
    };
    const set = buildSet();
    set.steps = [
      {
        id: 'step-1',
        xPct: 10,
        yPct: 20,
        imageIndex: 0,
        interactionType: 'spotlight',
        showOverlay: 'none',
        spotlightRadius: 25,
      },
    ];
    const { onSave } = renderModal(set);

    await waitFor(() =>
      expect(screen.getByTestId('radii-v2')).toHaveTextContent('true')
    );
    fireEvent.click(screen.getByRole('button', { name: 'Set Radius 40' }));
    closeEditor();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [saved] = onSave.mock.calls[0] as [GuidedLearningSet];
    expect(saved.schemaVersion).toBe(3);
    expect(saved.steps[0].spotlightRadius).toBe(40);
  });

  it('keeps a legacy set on legacy semantics when a spotlight step slide is unmeasured', async () => {
    const set = buildSet();
    set.steps = [
      {
        id: 'step-1',
        xPct: 10,
        yPct: 20,
        imageIndex: 0,
        interactionType: 'spotlight',
        showOverlay: 'none',
        spotlightRadius: 30,
      },
    ];
    const { onSave } = renderModal(set);

    editTitleAndClose();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [saved] = onSave.mock.calls[0] as [GuidedLearningSet];
    expect('schemaVersion' in saved).toBe(false);
    expect(saved.steps[0].spotlightRadius).toBe(30);
    expect(screen.getByTestId('radii-v2')).toHaveTextContent('false');
  });

  it('re-stamps an already-v2 set without touching radii', async () => {
    const set = { ...buildSet(), schemaVersion: 2 };
    set.steps = [
      {
        id: 'step-1',
        xPct: 10,
        yPct: 20,
        imageIndex: 0,
        interactionType: 'spotlight',
        showOverlay: 'none',
        spotlightRadius: 40,
      },
    ];
    const { onSave } = renderModal(set);

    editTitleAndClose();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [saved] = onSave.mock.calls[0] as [GuidedLearningSet];
    expect(saved.schemaVersion).toBe(3);
    expect(saved.steps[0].spotlightRadius).toBe(40);
  });

  it('saves the live (trimmed) title after an edit', async () => {
    const { onSave } = renderModal(buildSet());

    editTitleAndClose('  Renamed Set  ');

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [saved] = onSave.mock.calls[0] as [GuidedLearningSet];
    expect(saved.title).toBe('Renamed Set');
  });
});

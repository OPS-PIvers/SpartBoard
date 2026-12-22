import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuidedLearningSet, GuidedLearningStep } from '@/types';
import { useGuidedLearningEditorState } from './useGuidedLearningEditorState';
import { useSetDraftPersistence } from './useSetDraftPersistence';

const storage = vi.hoisted(() => ({
  deleteFile: vi.fn(),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'test-user' },
    isAdmin: true,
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
    deleteFile: storage.deleteFile,
    releaseGuidedLearningFiles: (
      _setId: string,
      _building: boolean,
      files: { storagePaths: string[] }
    ) => {
      files.storagePaths.forEach((p) => void storage.deleteFile(p));
      return Promise.resolve();
    },
  }),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn().mockResolvedValue(undefined),
    showConfirm: vi.fn().mockResolvedValue(false),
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

function buildV3Set(): GuidedLearningSet {
  return {
    id: 'set-v3',
    schemaVersion: 3,
    title: 'Studio Set',
    imageUrls: ['https://example.com/slide-1.png'],
    watchPace: 'calm',
    tourSetup: { widgets: ['time-tool'] },
    steps: [
      {
        id: 'step-1',
        xPct: 40,
        yPct: 30,
        imageIndex: 0,
        interactionType: 'tooltip',
        showOverlay: 'tooltip',
        text: 'Click **Start**',
        region: { shape: 'rect', wPct: 20, hPct: 10, cornerPct: 25 },
        calloutPin: { xPct: 70, yPct: 60 },
        cursor: { hide: true },
        narration: {
          source: 'recorded',
          url: 'https://example.com/take-1.webm',
          storagePath: 'narration/take-1.webm',
          durationMs: 2400,
        },
        tour: { anchor: 'dock.open-tools', action: 'click' },
      },
      {
        id: 'step-2',
        xPct: 60,
        yPct: 50,
        imageIndex: 0,
        interactionType: 'spotlight',
        showOverlay: 'none',
        region: {
          shape: 'polygon',
          wPct: 20,
          hPct: 20,
          points: [
            { x: 50, y: 40 },
            { x: 70, y: 40 },
            { x: 60, y: 60 },
          ],
        },
      },
    ],
    mode: 'guided',
    createdAt: 1000,
    updatedAt: 2000,
  };
}

function openEditor(set: GuidedLearningSet) {
  const onClose = vi.fn();
  const onSave = vi.fn().mockResolvedValue(undefined);
  const { result } = renderHook(() => {
    const state = useGuidedLearningEditorState({
      existingSet: set,
      existingMeta: null,
    });
    const persistence = useSetDraftPersistence({
      isOpen: true,
      set,
      editorState: state,
      onSave,
      onClose,
    });
    return { state, persistence };
  });
  return { result, onSave, onClose };
}

type Editor = ReturnType<typeof openEditor>;

const edit = (
  editor: Editor,
  change: (state: Editor['result']['current']['state']) => void
) => act(() => change(editor.result.current.state));

const save = (editor: Editor) =>
  act(() => editor.result.current.persistence.persistDraft());

const close = (editor: Editor) =>
  act(() => editor.result.current.persistence.closeEditor());

const isDirty = (editor: Editor) => editor.result.current.persistence.isDirty;

const savedBy = (editor: Editor) =>
  editor.onSave.mock.calls[0][0] as GuidedLearningSet;

const measureSlide = (editor: Editor) =>
  act(async () => {
    const { state } = editor.result.current;
    state.canvasMeasurementsRef.current = {
      containerWidth: 500,
      containerHeight: 500,
      naturalDims: new Map([
        ['https://example.com/slide-1.png', { width: 200, height: 100 }],
      ]),
    };
    state.notifyCanvasMeasured();
    await Promise.resolve();
  });

const spotlightSet = (spotlightRadius: number): GuidedLearningSet => ({
  ...buildSet(),
  steps: [
    {
      id: 'step-1',
      xPct: 10,
      yPct: 20,
      imageIndex: 0,
      interactionType: 'spotlight',
      showOverlay: 'none',
      spotlightRadius,
    },
  ],
});

const patchStep = (
  editor: Editor,
  index: number,
  patch: Partial<GuidedLearningStep>
) =>
  edit(editor, (state) =>
    state.updateStep({ ...state.steps[index], ...patch })
  );

beforeEach(() => {
  storage.deleteFile.mockReset().mockResolvedValue(undefined);
});

describe('set draft dirty state', () => {
  it('is dirty after an edit and clean again once it is reverted', () => {
    const editor = openEditor(buildSet());
    expect(isDirty(editor)).toBe(false);
    edit(editor, (s) => s.setTitle('Original Title!'));
    expect(isDirty(editor)).toBe(true);
    edit(editor, (s) => s.setTitle('Original Title'));
    expect(isDirty(editor)).toBe(false);
  });
});

describe('set draft save payload', () => {
  it('builds the saved set from the draft, omitting default-valued optional fields', async () => {
    const set = buildSet();
    const editor = openEditor(set);
    edit(editor, (s) => s.setTitle('  Edited Title  '));
    await save(editor);

    expect(editor.onSave.mock.calls[0][1]).toBeUndefined();
    const saved = savedBy(editor);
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
  });

  it('converts legacy spotlight radii once at load and saves them without re-converting', async () => {
    const editor = openEditor(spotlightSet(25));
    await measureSlide(editor);
    await waitFor(() =>
      expect(editor.result.current.state.spotlightRadiiV2).toBe(true)
    );
    edit(editor, (s) => s.setTitle('Edited Title'));
    await save(editor);
    const saved = savedBy(editor);
    expect(saved.schemaVersion).toBe(3);
    expect(saved.steps[0].spotlightRadius).toBe(50);

    cleanup();
    const again = openEditor(saved);
    await measureSlide(again);
    edit(again, (s) => s.setTitle('Edited Again'));
    await save(again);
    expect(savedBy(again).steps[0].spotlightRadius).toBe(50);
  });

  it('does not convert a radius edited after the load-time conversion', async () => {
    const editor = openEditor(spotlightSet(25));
    await measureSlide(editor);
    await waitFor(() =>
      expect(editor.result.current.state.spotlightRadiiV2).toBe(true)
    );
    patchStep(editor, 0, { spotlightRadius: 40 });
    await save(editor);
    expect(savedBy(editor).steps[0].spotlightRadius).toBe(40);
  });

  it('keeps a legacy set on legacy semantics when a spotlight step slide is unmeasured', async () => {
    const editor = openEditor(spotlightSet(30));
    edit(editor, (s) => s.setTitle('Edited Title'));
    await save(editor);
    const saved = savedBy(editor);
    expect('schemaVersion' in saved).toBe(false);
    expect(saved.steps[0].spotlightRadius).toBe(30);
    expect(editor.result.current.state.spotlightRadiiV2).toBe(false);
  });

  it('re-stamps an already-v2 set without touching radii', async () => {
    const editor = openEditor({ ...spotlightSet(40), schemaVersion: 2 });
    edit(editor, (s) => s.setTitle('Edited Title'));
    await save(editor);
    expect(savedBy(editor).schemaVersion).toBe(3);
    expect(savedBy(editor).steps[0].spotlightRadius).toBe(40);
  });
});

describe('set draft with a v3 set', () => {
  it('keeps every Studio field through a title edit', async () => {
    const set = buildV3Set();
    const editor = openEditor(set);
    edit(editor, (s) => s.setTitle('Renamed'));
    await save(editor);
    const saved = savedBy(editor);
    expect(saved.schemaVersion).toBe(3);
    expect(saved.watchPace).toEqual(set.watchPace);
    expect(saved.tourSetup).toEqual(set.tourSetup);
    expect(saved.steps).toEqual(set.steps);
  });

  it('stamps hasLiveTour on building sets from the mode, not the anchors', async () => {
    const first = openEditor({ ...buildV3Set(), isBuilding: true });
    patchStep(first, 1, {
      tour: { anchor: 'sidebar.boards', action: 'observe' },
    });
    await save(first);
    expect(savedBy(first).hasLiveTour).toBe(false);
    cleanup();

    const second = openEditor({
      ...buildV3Set(),
      mode: 'tour',
      isBuilding: true,
    });
    patchStep(second, 0, { tour: undefined });
    await save(second);
    expect(savedBy(second).hasLiveTour).toBe(true);
  });

  it('leaves hasLiveTour off personal sets, and saves a region-only edit', async () => {
    const editor = openEditor(buildV3Set());
    patchStep(editor, 0, {
      region: { shape: 'rect', wPct: 30, hPct: 12, cornerPct: 10 },
    });
    expect(isDirty(editor)).toBe(true);
    await save(editor);
    expect(savedBy(editor)).not.toHaveProperty('hasLiveTour');
    expect(savedBy(editor).steps[0].region).toMatchObject({
      wPct: 30,
      cornerPct: 10,
    });
  });

  const dropNarration = (editor: Editor) => {
    patchStep(editor, 0, { narration: undefined });
    expect(isDirty(editor)).toBe(true);
    edit(editor, (s) =>
      s.queueMediaDeletion({ storagePath: 'narration/take-1.webm' })
    );
  };

  it('deletes a queued file after the closing save', async () => {
    const editor = openEditor(buildV3Set());
    dropNarration(editor);
    await save(editor);
    close(editor);
    expect(editor.onClose).toHaveBeenCalledTimes(1);
    expect(storage.deleteFile).toHaveBeenCalledExactlyOnceWith(
      'narration/take-1.webm'
    );
  });

  it('keeps a queued file whose edit was undone', async () => {
    const editor = openEditor(buildV3Set());
    dropNarration(editor);
    edit(editor, (s) => s.undo());
    await save(editor);
    close(editor);
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });

  it('keeps a queued file when the closing save fails', async () => {
    const editor = openEditor(buildV3Set());
    editor.onSave.mockRejectedValue(new Error('offline'));
    dropNarration(editor);
    await expect(save(editor)).rejects.toThrow('offline');
    close(editor);
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });
});

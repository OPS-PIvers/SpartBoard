import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import type { GuidedLearningSet } from '@/types';
import { DashboardContext } from '@/context/DashboardContextValue';
import { WebTourEditor } from './WebTourEditor';
import { picturesSignature, targetsSignature } from './webStepReview';
import type { WebTourCheckEvent } from './extensionClient';
import type { TourRun } from '@/components/tours/tourRuns';
import type { RecordedWebStep } from './recorderProtocol';

const auth = vi.hoisted(() => ({
  connector: true,
  onSaved: null as ((set: GuidedLearningSet) => void) | null,
}));
const storage = vi.hoisted(() => ({
  WEB_TOUR_PICTURE_MAX_BYTES: 5 * 1024 * 1024,
  saveWebTourDraft: vi.fn((_set: GuidedLearningSet) => Promise.resolve()),
  loadWebTourDraft: vi.fn(),
  publishWebTour: vi.fn(
    (
      _id: string,
      _uid: string,
      _check?: (d: GuidedLearningSet) => void,
      _keep?: Iterable<string>
    ) => Promise.resolve()
  ),
  deleteWebTourDraft: vi.fn(() => Promise.resolve()),
  setWebTourCheckRun: vi.fn(() => Promise.resolve()),
  setWebTourFixes: vi.fn((_set: GuidedLearningSet) => Promise.resolve()),
  uploadWebTourPicture: vi.fn(() =>
    Promise.resolve('web_tour_pictures/t1/abc.jpg')
  ),
  loadWebTourPicture: vi.fn(() => Promise.resolve(new ArrayBuffer(4))),
  sweepWebTourPictures: vi.fn(
    (
      _id: string,
      _opts?: { keep?: Iterable<string>; replaced?: Iterable<string> }
    ) => Promise.resolve([] as string[])
  ),
  duplicateWebTourDraft: vi.fn((set: GuidedLearningSet) =>
    Promise.resolve({ ...set, id: 't2', title: `${set.title} (Copy)` })
  ),
  watchWebTourDraft: vi.fn(
    (_id: string, onSaved: (set: GuidedLearningSet) => void) => {
      auth.onSaved = onSaved;
      return () => undefined;
    }
  ),
  WebTourSaveConflict: class WebTourSaveConflict extends Error {},
}));
vi.mock('@/components/tours/webTours', () => storage);
vi.mock(
  '@/components/widgets/GuidedLearning/utils/redactImage',
  async (orig) => ({
    ...(await orig<
      typeof import('@/components/widgets/GuidedLearning/utils/redactImage')
    >()),
    redactImage: () => Promise.resolve(new Blob(['x'], { type: 'image/png' })),
  })
);

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'admin-1' },
    isAdmin: true,
    canAccessFeature: () => auth.connector,
  }),
}));
const ext = vi.hoisted(() => ({
  protocol: 2,
  onCheck: null as ((e: WebTourCheckEvent) => void) | null,
  startWebTour: vi.fn(() => Promise.resolve({ ok: true, tabId: 3 })),
}));
vi.mock('./extensionClient', async (orig) => ({
  ...(await orig<typeof import('./extensionClient')>()),
  startWebTour: ext.startWebTour,
  watchWebTourCheck: (_id: string, onEvent: (e: WebTourCheckEvent) => void) => {
    ext.onCheck = onEvent;
    return () => undefined;
  },
  pingExtension: () =>
    Promise.resolve({
      kind: 'ready',
      protocol: ext.protocol,
      version: '1',
      profile: 'staff',
    }),
}));
const live = vi.hoisted(() => ({
  tour: null as null | { set: unknown; publishedAt: number },
  runs: [] as unknown[],
}));
vi.mock('@/components/tours/publishedTours', () => ({
  usePublishedTour: () => ({ loaded: true, tour: live.tour }),
}));
vi.mock('@/components/tours/tourRuns', () => ({
  loadTourRuns: () => Promise.resolve(live.runs),
}));
vi.mock('./useCopyWebTourLink', () => ({
  useCopyWebTourLink: () => () => Promise.resolve(true),
}));

const rec = vi.hoisted(() => ({
  link: 'off',
  connect: vi.fn(),
  disconnect: vi.fn(),
  repick: vi.fn(),
  record: vi.fn(),
  onRecordEnded: null as null | ((added: number, failed: boolean) => void),
  onRecheck: null as null | (() => void),
  onRestart: null as null | (() => void),
  onStep: null as null | ((step: RecordedWebStep) => Promise<void>),
  onRepicked: null as null | ((step: RecordedWebStep) => Promise<void>),
  onFixEnded: null as
    null | ((stepId: string, why: 'cancelled' | 'failed') => void),
}));
vi.mock('./useWebTourRecorder', () => ({
  useWebTourRecorder: (opts: {
    onStep: (step: RecordedWebStep) => Promise<void>;
    onRepicked?: (step: RecordedWebStep) => Promise<void>;
    onFixEnded?: (stepId: string, why: 'cancelled' | 'failed') => void;
    onRecordEnded?: (added: number, failed: boolean) => void;
    onRecheck?: () => void;
    onRestart?: () => void;
  }) => {
    rec.onRecheck = opts.onRecheck ?? null;
    rec.onRestart = opts.onRestart ?? null;
    rec.onRecordEnded = opts.onRecordEnded ?? null;
    rec.onStep = opts.onStep;
    rec.onRepicked = opts.onRepicked ?? null;
    rec.onFixEnded = opts.onFixEnded ?? null;
    return {
      link: rec.link,
      connect: rec.connect,
      disconnect: rec.disconnect,
      repick: rec.repick,
      record: rec.record,
    };
  },
}));

vi.mock('./pictureFiles', async (orig) => ({
  ...(await orig<typeof import('./pictureFiles')>()),
  cropImage: vi.fn(() =>
    Promise.resolve({
      blob: new Blob(['c'], { type: 'image/jpeg' }),
      w: 40,
      h: 20,
    })
  ),
  imageSize: vi.fn(() => Promise.resolve({ w: 300, h: 200 })),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: () => Promise.resolve(true) }),
}));

const tour = (name: string): GuidedLearningSet => ({
  id: 't1',
  title: 'Schoology materials',
  imageUrls: [],
  mode: 'tour',
  surface: 'web',
  createdAt: 1,
  updatedAt: 1,
  steps: [
    {
      id: 's1',
      xPct: 50,
      yPct: 50,
      imageIndex: 0,
      interactionType: 'tooltip',
      label: 'Open the course',
      text: '',
      web: {
        urlPattern: 'https://orono.schoology.com/course/*/materials',
        action: 'click',
        locator: { role: 'link', name },
      },
    },
  ],
});

const checked = (set: GuidedLearningSet): GuidedLearningSet => ({
  ...set,
  webTourChecked: {
    by: 'admin-1',
    at: 1,
    sig: targetsSignature(set),
    results: Object.fromEntries(set.steps.map((s) => [s.id, 'found'])),
  },
});

const renderEditor = (
  set: GuidedLearningSet,
  startCheck = false,
  fixStepId?: string
) =>
  render(
    <DashboardContext.Provider
      value={
        {
          rosters: [{ students: [{ firstName: 'Alice', lastName: 'Nguyen' }] }],
        } as unknown as React.ContextType<typeof DashboardContext>
      }
    >
      <WebTourEditor
        initial={set}
        onClose={() => undefined}
        startCheck={startCheck}
        initialStepId={fixStepId}
        startFix={!!fixStepId}
      />
    </DashboardContext.Provider>
  );

const rowItem = (step: number, name: string) => {
  fireEvent.click(
    screen.getByRole('button', { name: `Actions for step ${step}` })
  );
  return screen.getByRole('menuitem', { name });
};
const rowIds = () =>
  screen
    .getAllByTestId('tour-editor-step')
    .map((el) => el.getAttribute('data-step-id'));

const main = () => screen.getByTestId('tour-shell-main');
const publishButton = () => {
  expect(main()).toHaveAttribute('data-state', 'publish');
  return main();
};
const openMore = () => fireEvent.click(screen.getByTestId('tour-step-more'));
const menuItem = (name: string) => {
  fireEvent.click(screen.getByTestId('tour-shell-menu'));
  return screen.getByRole('menuitem', { name });
};
const statusLine = () => screen.getByTestId('tour-shell-status');

const withPicture = (set: GuidedLearningSet): GuidedLearningSet => ({
  ...set,
  steps: set.steps.map((st) =>
    st.web
      ? {
          ...st,
          web: {
            ...st.web,
            picture: { path: 'web_tour_pictures/t1/a.jpg', w: 10, h: 10 },
          },
        }
      : st
  ),
});

beforeEach(() => {
  vi.clearAllMocks();
  ext.protocol = 2;
  ext.onCheck = null;
  live.tour = null;
  live.runs = [];
  rec.link = 'off';
  rec.onStep = null;
  auth.connector = true;
  auth.onSaved = null;
});

describe('WebTourEditor', () => {
  it('publishes a checked tour without pictures or student data straight away', async () => {
    renderEditor(checked(tour('Biology 7')));
    expect(publishButton()).toBeEnabled();
    fireEvent.click(publishButton());
    await waitFor(() => expect(storage.publishWebTour).toHaveBeenCalled());
    expect(screen.queryByText('Before you publish')).toBeNull();
  });

  it('hides student data at publish and lists what it hid', async () => {
    const set = tour('Biology 7');
    set.steps[0] = { ...set.steps[0], text: 'Ask Alice Nguyen' };
    renderEditor(checked(set));
    fireEvent.click(publishButton());
    expect(await screen.findByText('Student data hidden')).toBeInTheDocument();
    expect(screen.queryByText('Alice Nguyen')).toBeNull();
    fireEvent.click(
      within(
        screen.getByRole('dialog', { name: 'Before you publish' })
      ).getByRole('button', { name: 'Publish' })
    );
    await waitFor(() => expect(storage.publishWebTour).toHaveBeenCalled());
    const saved = storage.saveWebTourDraft.mock.calls.at(-1)?.[0];
    expect(JSON.stringify(saved)).not.toContain('Alice');
  });

  it('asks for a new check when publish hides student data in a target', async () => {
    renderEditor(checked(tour('Alice Nguyen')));
    openMore();
    for (const hit of screen.getAllByText('Alice Nguyen'))
      expect(hit.tagName).toBe('MARK');
    fireEvent.click(publishButton());
    expect(
      await screen.findByText(
        'Student data was hidden in a step target. Check the tour again.'
      )
    ).toBeInTheDocument();
    expect(storage.publishWebTour).not.toHaveBeenCalled();
    expect(main()).toHaveAttribute('data-state', 'check');
  });

  it('asks about the pictures once, then publishes without asking again', async () => {
    renderEditor(checked(withPicture(tour('Biology 7'))));
    fireEvent.click(publishButton());
    expect(
      await screen.findByText('Anything private in these pictures?')
    ).toBeInTheDocument();
    fireEvent.click(
      within(
        screen.getByRole('dialog', { name: 'Before you publish' })
      ).getByRole('button', { name: 'Publish' })
    );
    await waitFor(() =>
      expect(storage.publishWebTour).toHaveBeenCalledTimes(1)
    );
    const saved = storage.saveWebTourDraft.mock.calls.at(-1)?.[0];
    expect(saved?.webPicturesChecked?.by).toBe('admin-1');
    await waitFor(() => expect(publishButton()).toBeEnabled());
    fireEvent.click(publishButton());
    await waitFor(() =>
      expect(storage.publishWebTour).toHaveBeenCalledTimes(2)
    );
    expect(
      screen.queryByText('Anything private in these pictures?')
    ).toBeNull();
  });

  it('goes to the blur tool from the picture check', async () => {
    renderEditor(checked(withPicture(tour('Biology 7'))));
    fireEvent.click(publishButton());
    await screen.findByText('Anything private in these pictures?');
    const blurs = screen.getAllByRole('button', { name: 'Blur' });
    fireEvent.click(blurs[blurs.length - 1]);
    expect(
      await screen.findByRole('button', { name: 'Apply blur' })
    ).toBeDisabled();
    expect(storage.publishWebTour).not.toHaveBeenCalled();
  });

  it('runs the gate on the draft publishing reads', async () => {
    renderEditor(checked(tour('Biology 7')));
    fireEvent.click(publishButton());
    await waitFor(() => expect(storage.publishWebTour).toHaveBeenCalled());
    const [id, uid, check] = storage.publishWebTour.mock
      .calls[0] as unknown as [string, string, (d: GuidedLearningSet) => void];
    expect([id, uid]).toEqual(['t1', 'admin-1']);
    expect(() => check(tour('Alice Nguyen'))).toThrow(/student-data/);
    expect(() => check(checked(withPicture(tour('Biology 7'))))).toThrow(
      /pictures-unchecked/
    );
    expect(() => check(checked(tour('Biology 7')))).not.toThrow();
    const moved = checked(tour('Biology 7'));
    expect(() =>
      check({
        ...moved,
        steps: [
          ...moved.steps,
          ...tour('Grades').steps.map((s) => ({ ...s, id: 's2' })),
        ],
      })
    ).toThrow(/unchecked/);
  });

  it('asks for a check before Publish, and says why it cannot run here', async () => {
    renderEditor(tour('Biology 7'));
    expect(main()).toHaveAttribute('data-state', 'check');
    expect(main()).toBeDisabled();
    await waitFor(() =>
      expect(statusLine()).toHaveTextContent(
        'Checking needs the Spartboard extension'
      )
    );
  });

  it('keeps Check tour off on an extension without check mode', async () => {
    ext.protocol = 5;
    renderEditor(tour('Biology 7'));
    await waitFor(() => expect(ext.onCheck).toBeNull());
    expect(screen.getByRole('button', { name: 'Check tour' })).toBeDisabled();
  });

  it('checks the tour on the site and shows each step result', async () => {
    ext.protocol = 6;
    renderEditor(tour('Biology 7'));
    const button = screen.getByRole('button', { name: 'Check tour' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalled());
    const [handoff, url, index, runId] = ext.startWebTour.mock
      .calls[0] as unknown as [
      { steps: { id: string }[] },
      string,
      number,
      string,
    ];
    expect([url, index]).toEqual(['https://orono.schoology.com/', 0]);
    expect(runId).toEqual(expect.any(String));
    expect(handoff.steps.map((s) => s.id)).toEqual(['s1']);
    act(() =>
      ext.onCheck?.({
        type: 'web-tour/check-step',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        result: 'weak',
      })
    );
    expect(screen.getAllByText('Weak match').length).toBeGreaterThan(0);
    expect(main()).toHaveAttribute('data-state', 'check');
    act(() =>
      ext.onCheck?.({
        type: 'web-tour/check-step',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        result: 'found',
      })
    );
    expect(screen.getAllByText('Found').length).toBeGreaterThan(0);
    expect(publishButton()).toBeEnabled();
    act(() =>
      ext.onCheck?.({
        type: 'web-tour/check-end',
        setId: 't1',
        runId,
        stepIndex: 0,
        done: true,
      })
    );
    expect(screen.getByText('All 1 step found.')).toBeInTheDocument();
    expect(storage.setWebTourCheckRun).toHaveBeenLastCalledWith(
      't1',
      expect.objectContaining({ results: { s1: 'found' } })
    );
    expect(storage.saveWebTourDraft).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Step type'), {
      target: { value: 'observe' },
    });
    expect(screen.queryByText('Found')).toBeNull();
    expect(main()).toHaveAttribute('data-state', 'check');
  });

  it('publishes a weak match once the admin confirms it is the right element', async () => {
    ext.protocol = 6;
    renderEditor(tour('Biology 7'));
    const button = screen.getByRole('button', { name: 'Check tour' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalled());
    const runId = (ext.startWebTour.mock.calls[0] as unknown as string[])[3];
    act(() =>
      ext.onCheck?.({
        type: 'web-tour/check-step',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        result: 'weak',
      })
    );
    expect(main()).toHaveAttribute('data-state', 'check');
    fireEvent.click(screen.getByRole('button', { name: "Yes, it's right" }));
    expect(screen.getByText('Weak match, confirmed')).toBeInTheDocument();
    expect(publishButton()).toBeEnabled();
    expect(storage.setWebTourCheckRun).toHaveBeenLastCalledWith(
      't1',
      expect.objectContaining({
        results: { s1: 'weak' },
        accepted: { s1: expect.any(String) as string },
      })
    );
    expect(storage.saveWebTourDraft).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Undo confirm' }));
    expect(main()).toHaveAttribute('data-state', 'check');
  });

  it('saves a check run fix, and using it replaces the target and expires the check (C14)', async () => {
    ext.protocol = 7;
    renderEditor(tour('Biology 7'));
    const button = screen.getByRole('button', { name: 'Check tour' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalled());
    const runId = (ext.startWebTour.mock.calls[0] as unknown as string[])[3];
    act(() => {
      ext.onCheck?.({
        type: 'web-tour/check-step',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        result: 'weak',
      });
      ext.onCheck?.({
        type: 'web-tour/suggest',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        locator: { role: 'link', name: 'Biology 7 (2026)' },
      });
    });
    const panel = screen.getByRole('region', { name: 'Suggested fix' });
    expect(panel).toHaveTextContent('Biology 7 (2026)');
    expect(storage.setWebTourFixes).toHaveBeenCalled();
    expect(storage.saveWebTourDraft).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use this fix' }));
    expect(screen.queryByRole('region', { name: 'Suggested fix' })).toBeNull();
    expect(main()).toHaveAttribute('data-state', 'check');
    await waitFor(() => expect(storage.saveWebTourDraft).toHaveBeenCalled());
    const saved = storage.saveWebTourDraft.mock.calls.at(-1)?.[0];
    expect(saved?.steps[0].web?.locator).toEqual({
      role: 'link',
      name: 'Biology 7 (2026)',
    });
  });

  it("saves a check run's fresh picture with its fix, and using the fix swaps the step's picture in (C15)", async () => {
    ext.protocol = 7;
    renderEditor(tour('Biology 7'));
    const button = screen.getByRole('button', { name: 'Check tour' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalled());
    const runId = (ext.startWebTour.mock.calls[0] as unknown as string[])[3];
    act(() => {
      ext.onCheck?.({
        type: 'web-tour/check-step',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        result: 'weak',
      });
      ext.onCheck?.({
        type: 'web-tour/suggest',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        locator: { role: 'link', name: 'Biology 7 (2026)' },
        picture: {
          dataUrl: 'data:image/jpeg;base64,AAAA',
          w: 400,
          h: 200,
          target: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
        },
      });
    });
    await waitFor(() =>
      expect(storage.setWebTourFixes).toHaveBeenLastCalledWith(
        expect.objectContaining({
          webSuggestions: {
            s1: expect.objectContaining({
              picture: expect.objectContaining({
                path: 'web_tour_pictures/t1/abc.jpg',
              }) as unknown,
            }) as unknown,
          },
        })
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use this fix' }));
    await waitFor(() => expect(storage.saveWebTourDraft).toHaveBeenCalled());
    const saved = storage.saveWebTourDraft.mock.calls.at(-1)?.[0];
    expect(saved?.steps[0].web?.picture).toMatchObject({
      path: 'web_tour_pictures/t1/abc.jpg',
      w: 400,
      h: 200,
      handBlurred: false,
    });
  });

  it("keeps a check fix's picture when the run sends the same fix again without one", async () => {
    ext.protocol = 7;
    renderEditor(tour('Biology 7'));
    const button = screen.getByRole('button', { name: 'Check tour' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalled());
    const runId = (ext.startWebTour.mock.calls[0] as unknown as string[])[3];
    const suggest = (withPicture: boolean) =>
      ext.onCheck?.({
        type: 'web-tour/suggest',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        locator: { role: 'link', name: 'Biology 7 (2026)' },
        ...(withPicture
          ? {
              picture: {
                dataUrl: 'data:image/jpeg;base64,AAAA',
                w: 400,
                h: 200,
              },
            }
          : {}),
      });
    act(() => {
      ext.onCheck?.({
        type: 'web-tour/check-step',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        result: 'weak',
      });
      suggest(true);
    });
    await waitFor(() =>
      expect(storage.setWebTourFixes).toHaveBeenLastCalledWith(
        expect.objectContaining({
          webSuggestions: {
            s1: expect.objectContaining({
              picture: expect.anything() as unknown,
            }) as unknown,
          },
        })
      )
    );
    act(() => {
      suggest(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use this fix' }));
    await waitFor(() => expect(storage.saveWebTourDraft).toHaveBeenCalled());
    const saved = storage.saveWebTourDraft.mock.calls.at(-1)?.[0];
    expect(saved?.steps[0].web?.picture?.path).toBe(
      'web_tour_pictures/t1/abc.jpg'
    );
  });

  it('drops a check fix once a later result finds the step clearly', async () => {
    ext.protocol = 7;
    renderEditor(tour('Biology 7'));
    const button = screen.getByRole('button', { name: 'Check tour' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalled());
    const runId = (ext.startWebTour.mock.calls[0] as unknown as string[])[3];
    const step = (result: 'weak' | 'found') =>
      ext.onCheck?.({
        type: 'web-tour/check-step',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        result,
      });
    act(() => {
      step('weak');
      ext.onCheck?.({
        type: 'web-tour/suggest',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        locator: { role: 'link', name: 'Biology 7 (2026)' },
      });
    });
    expect(screen.getByRole('region', { name: 'Suggested fix' })).toBeTruthy();
    act(() => step('found'));
    expect(screen.queryByRole('region', { name: 'Suggested fix' })).toBeNull();
    expect(storage.setWebTourFixes).toHaveBeenLastCalledWith(
      expect.objectContaining({ webSuggestions: {} })
    );
  });

  it("never shows a student's name or page title from a teacher's run (C15)", async () => {
    const set = tour('Biology 7');
    const run: TourRun = {
      v: 9,
      startedAt: 3,
      furthest: 0,
      done: false,
      misses: ['s1'],
      surface: 'web',
      weak: [],
      fixes: {
        s1: {
          role: 'link',
          name: 'Jane Smith',
          pageTitle: 'Smith, Jane - Grades',
          css: 'tr.student > a',
        },
      },
    };
    live.tour = { set, publishedAt: 9 };
    live.runs = [run, { ...run, startedAt: 4 }];
    renderEditor(set);
    const panel = await screen.findByRole('region', { name: 'Suggested fix' });
    expect(panel).toHaveTextContent('tr.student > a');
    expect(document.body.textContent).not.toMatch(/Jane|Smith|Grades/);
  });

  it.each([
    ['swaps in', true],
    ['leaves out', false],
  ])(
    "%s an admin run's picture, depending on whether its file still loads (AB-699)",
    async (_what, loads) => {
      const set = tour('Biology 7');
      const path = 'web_tour_pictures/t1/run.jpg';
      const run: TourRun = {
        v: 9,
        startedAt: 3,
        furthest: 0,
        done: false,
        misses: ['s1'],
        surface: 'web',
        weak: [],
        admin: true,
        fixes: { s1: { role: 'link', name: 'Biology 7', css: 'a.course' } },
        pictures: { s1: { path, w: 4, h: 2, handBlurred: false } },
      };
      live.tour = { set, publishedAt: 9 };
      live.runs = [run];
      storage.loadWebTourPicture.mockImplementation(() =>
        loads
          ? Promise.resolve(new ArrayBuffer(4))
          : Promise.reject(new Error('object-not-found'))
      );
      try {
        renderEditor(set);
        fireEvent.click(
          await screen.findByRole('button', { name: 'Use this fix' })
        );
        await waitFor(() =>
          expect(storage.saveWebTourDraft).toHaveBeenCalled()
        );
        const web =
          storage.saveWebTourDraft.mock.calls.at(-1)?.[0].steps[0].web;
        expect(web?.locator.css).toBe('a.course');
        expect(web?.picture?.path).toBe(loads ? path : undefined);
      } finally {
        storage.loadWebTourPicture.mockImplementation(() =>
          Promise.resolve(new ArrayBuffer(4))
        );
      }
    }
  );

  it('shows a fix from teacher runs only once two agree, and dismisses it (C16)', async () => {
    const set = tour('Biology 7');
    const run = (uid: string): TourRun => ({
      v: 9,
      startedAt: uid === 'u1' ? 3 : 4,
      furthest: 0,
      done: false,
      misses: ['s1'],
      surface: 'web',
      weak: [],
      fixes: { s1: { role: 'link', name: 'Biology 7', css: 'a.course' } },
    });
    live.tour = { set, publishedAt: 9 };
    live.runs = [run('u1')];
    const { unmount } = renderEditor(set);
    await act(() => Promise.resolve());
    expect(screen.queryByRole('region', { name: 'Suggested fix' })).toBeNull();
    unmount();
    live.runs = [run('u1'), run('u2')];
    renderEditor(set);
    expect(
      await screen.findByRole('region', { name: 'Suggested fix' })
    ).toHaveTextContent('a.course');
    expect(screen.getAllByText('Suggested fix').length).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('region', { name: 'Suggested fix' })).toBeNull();
    expect(storage.setWebTourFixes).toHaveBeenLastCalledWith(
      expect.objectContaining({
        webFixDismissed: { s1: expect.any(String) as unknown },
      })
    );
    expect(storage.saveWebTourDraft).not.toHaveBeenCalled();
  });

  it('offers Fix on site for a step found only by page position', async () => {
    ext.protocol = 3;
    const weak = tour('Biology 7');
    const web = weak.steps[0].web;
    if (!web) throw new Error('no web');
    weak.steps[0] = {
      ...weak.steps[0],
      web: { ...web, locator: { css: 'div > a' } },
    };
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderEditor(weak);
    expect(screen.getByText('Needs checking')).toBeInTheDocument();
    expect(
      screen.getByText('This step may not find its target on the site.')
    ).toBeInTheDocument();
    const fix = screen.getByRole('button', { name: 'Fix on site' });
    await waitFor(() => expect(fix).toBeEnabled());
    fireEvent.click(fix);
    expect(open).toHaveBeenCalledWith(
      'https://orono.schoology.com/',
      '_blank',
      'noopener,noreferrer'
    );
    open.mockRestore();
  });

  it('has the extension open the site for Fix on site, with no new tab from the page', async () => {
    ext.protocol = 17;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderEditor(tour('Biology 7'));
    const fix = screen.getByRole('button', { name: 'Fix on site' });
    await waitFor(() => expect(fix).toBeEnabled());
    await waitFor(() => {
      fireEvent.click(fix);
      expect(rec.repick).toHaveBeenLastCalledWith('s1', {
        url: 'https://orono.schoology.com/',
        n: 1,
        retake: false,
      });
    });
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByTestId('web-tour-status')).toHaveTextContent(
      'Opening the site to fix step 1.'
    );
    act(() => rec.onFixEnded?.('s1', 'failed'));
    expect(screen.getByTestId('web-tour-status')).toHaveTextContent(
      "The site couldn't be opened."
    );
    act(() => rec.onFixEnded?.('s1', 'cancelled'));
    expect(screen.queryByTestId('web-tour-status')).toBeNull();
    open.mockRestore();
  });

  it('goes to the site by itself for a step the check could not find, when the list asked', async () => {
    ext.protocol = 17;
    const set = tour('Biology 7');
    const failed: GuidedLearningSet = {
      ...set,
      webTourChecked: {
        by: 'admin-1',
        at: 1,
        sig: targetsSignature(set),
        results: { s1: 'none' },
      },
    };
    renderEditor(failed, false, 's1');
    await waitFor(() =>
      expect(rec.repick).toHaveBeenCalledWith('s1', {
        url: 'https://orono.schoology.com/',
        n: 1,
        retake: false,
      })
    );
  });

  it('stays in the editor when the opening step was found', async () => {
    ext.protocol = 17;
    renderEditor(checked(tour('Biology 7')), false, 's1');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Fix on site' })).toBeEnabled()
    );
    expect(rec.repick).not.toHaveBeenCalled();
  });

  it('drops Needs checking once Check tour found a page-position step', () => {
    const weak = tour('Biology 7');
    const web = weak.steps[0].web;
    if (!web) throw new Error('no web');
    weak.steps[0] = {
      ...weak.steps[0],
      web: { ...web, locator: { css: 'div > a' } },
    };
    renderEditor(checked(weak));
    expect(screen.queryByText('Needs checking')).toBeNull();
    expect(
      screen.queryByText('This step may not find its target on the site.')
    ).toBeNull();
  });

  it('keeps Fix on site off on an extension without it', () => {
    const weak = tour('Biology 7');
    const web = weak.steps[0].web;
    if (!web) throw new Error('no web');
    weak.steps[0] = { ...weak.steps[0], web: { ...web, locator: {} } };
    renderEditor(weak);
    expect(screen.getByRole('button', { name: 'Fix on site' })).toBeDisabled();
  });

  it('changes the step type', async () => {
    vi.useFakeTimers();
    try {
      renderEditor(tour('Biology 7'));
      fireEvent.change(screen.getByLabelText('Step type'), {
        target: { value: 'observe' },
      });
      await vi.advanceTimersByTimeAsync(1000);
      const saved = storage.saveWebTourDraft.mock.calls.at(-1)?.[0];
      expect(saved?.steps[0].web?.action).toBe('observe');
    } finally {
      vi.useRealTimers();
    }
  });

  it('never saves the draft again after Delete', async () => {
    vi.useFakeTimers();
    try {
      renderEditor(tour('Biology 7'));
      fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
      fireEvent.change(screen.getByLabelText('Title'), {
        target: { value: 'Renamed' },
      });
      fireEvent.click(menuItem('Delete web tour'));
      await vi.advanceTimersByTimeAsync(2000);
      expect(storage.deleteWebTourDraft).toHaveBeenCalledWith('t1');
      expect(storage.saveWebTourDraft).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('warns when no roster is loaded', () => {
    render(
      <WebTourEditor initial={tour('Biology 7')} onClose={() => undefined} />
    );
    expect(screen.getByText(/No class rosters are loaded/)).toBeInTheDocument();
  });

  it('previews the step on its picture with the real ring, tip and bar', async () => {
    const set = withPicture(checked(tour('Biology 7')));
    const web = set.steps[0].web;
    if (!web) throw new Error('no web');
    set.steps[0] = {
      ...set.steps[0],
      text: 'Opens the course page.',
      web: {
        ...web,
        picture: {
          path: 'web_tour_pictures/t1/a.jpg',
          w: 1280,
          h: 900,
          target: { x: 0.4, y: 0.45, w: 0.2, h: 0.1 },
          cssW: 640,
        },
      },
    };
    renderEditor(set);
    const stage = screen.getByTestId('web-stage');
    await waitFor(() =>
      expect(within(stage).getByTestId('tour-spotlight-ring')).toBeTruthy()
    );
    expect(within(stage).getByTestId('web-stage-frame')).toHaveStyle({
      width: '640px',
      height: '450px',
    });
    const ring = within(stage).getByTestId('tour-spotlight-ring');
    expect(ring.getAttribute('x')).toBe(String(0.4 * 640 - 6));
    expect(ring.getAttribute('width')).toBe(String(0.2 * 640 + 12));
    expect(within(stage).queryByTestId('web-stage-no-ring')).toBeNull();
    expect(within(stage).getByTestId('tour-step-title')).toHaveTextContent(
      'Open the course'
    );
    expect(within(stage).getByText('Opens the course page.')).toBeTruthy();
    const frame = within(stage).getByTestId('web-stage-frame');
    expect(within(stage).getByTestId('tour-bar')).toBeTruthy();
    expect(within(frame).queryByTestId('tour-bar')).toBeNull();
    expect(within(frame).getByTestId('tour-callout')).toBeTruthy();
  });

  it('draws no ring and says why when an older step cannot be placed', async () => {
    const set = withPicture(checked(tour('Biology 7')));
    const web = set.steps[0].web;
    if (!web) throw new Error('no web');
    set.steps[0] = {
      ...set.steps[0],
      web: {
        ...web,
        locator: { ...web.locator, box: { x: 0.4, y: 0.4, w: 0.1, h: 0.05 } },
      },
    };
    renderEditor(set);
    const stage = screen.getByTestId('web-stage');
    expect(
      await within(stage).findByTestId('web-stage-no-ring')
    ).toHaveTextContent('Retake or fix this step on the site');
    expect(within(stage).queryByTestId('tour-spotlight-ring')).toBeNull();
    const dock = within(stage).getByTestId('web-stage-dock');
    expect(within(dock).getByTestId('tour-callout')).toBeTruthy();
    expect(
      within(within(stage).getByTestId('web-stage-frame')).queryByTestId(
        'tour-callout'
      )
    ).toBeNull();
  });

  it('shows Play only once the tour is published', () => {
    renderEditor(checked(tour('Biology 7')));
    expect(screen.queryByTestId('tour-shell-play')).toBeNull();
  });

  const blurAndPublish = async () => {
    const view = renderEditor(withPicture(checked(tour('Biology 7'))));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Select picture' })
    );
    fireEvent.click(
      within(screen.getByRole('toolbar', { name: 'Picture tools' })).getByRole(
        'button',
        { name: 'Blur' }
      )
    );
    await waitFor(() =>
      expect(screen.getByTestId('web-stage-blur').firstChild).toBeTruthy()
    );
    const area = screen.getByRole('img', { name: /Drag across what to blur/ });
    area.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    area.setPointerCapture = () => undefined;
    fireEvent.pointerDown(area, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(area, { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(area, { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Apply blur' }));
    await waitFor(() =>
      expect(storage.uploadWebTourPicture).toHaveBeenCalled()
    );
    await waitFor(() =>
      expect(
        storage.saveWebTourDraft.mock.calls.at(-1)?.[0].steps[0].web?.picture
          ?.path
      ).toBe('web_tour_pictures/t1/abc.jpg')
    );
    fireEvent.click(main());
    await screen.findByText('Anything private in these pictures?');
    fireEvent.click(
      within(
        screen.getByRole('dialog', { name: 'Before you publish' })
      ).getByRole('button', { name: 'Publish' })
    );
    await waitFor(() => expect(storage.publishWebTour).toHaveBeenCalled());
    return view;
  };

  const sweepCall = (i: number) =>
    storage.sweepWebTourPictures.mock.calls[i] as [
      string,
      { keep?: Iterable<string>; replaced?: Iterable<string> },
    ];

  it('marks a picture blurred by hand, so a suggested fix never swaps it out', async () => {
    await blurAndPublish();
    const saved = storage.saveWebTourDraft.mock.calls.find(
      (c) => c[0].steps[0].web?.picture?.path === 'web_tour_pictures/t1/abc.jpg'
    )?.[0];
    expect(saved?.steps[0].web?.picture?.handBlurred).toBe(true);
  });

  it('keeps a blurred-over picture through publish, so undo can bring it back', async () => {
    await blurAndPublish();
    const keep = [...(storage.publishWebTour.mock.calls[0][3] ?? [])];
    expect(keep).toContain('web_tour_pictures/t1/a.jpg');
    await waitFor(() =>
      expect(storage.sweepWebTourPictures).toHaveBeenCalledTimes(2)
    );
    expect([...(sweepCall(1)[1].keep ?? [])]).toContain(
      'web_tour_pictures/t1/a.jpg'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(
        storage.saveWebTourDraft.mock.calls.at(-1)?.[0].steps[0].web?.picture
          ?.path
      ).toBe('web_tour_pictures/t1/a.jpg')
    );
  });

  it('deletes the blurred-over original once the editor closes', async () => {
    const { unmount } = await blurAndPublish();
    unmount();
    await waitFor(() =>
      expect(storage.sweepWebTourPictures).toHaveBeenCalledTimes(3)
    );
    const [id, opts] = sweepCall(2);
    expect(id).toBe('t1');
    expect([...(opts.replaced ?? [])]).toContain('web_tour_pictures/t1/a.jpg');
    expect([...(opts.keep ?? [])]).not.toContain('web_tour_pictures/t1/a.jpg');
    expect([...(opts.keep ?? [])]).toContain('web_tour_pictures/t1/abc.jpg');
  });

  it('sweeps pictures an earlier session left behind when it opens', () => {
    renderEditor(withPicture(checked(tour('Biology 7'))));
    expect(storage.sweepWebTourPictures).toHaveBeenCalledWith('t1', {
      keep: ['web_tour_pictures/t1/a.jpg'],
    });
  });

  it('shows picture tools only once the stage picture is selected', async () => {
    renderEditor(withPicture(checked(tour('Biology 7'))));
    expect(screen.queryByRole('toolbar', { name: 'Picture tools' })).toBeNull();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Select picture' })
    );
    const tools = screen.getByRole('toolbar', { name: 'Picture tools' });
    fireEvent.click(within(tools).getByRole('button', { name: 'Blur' }));
    expect(
      await screen.findByRole('button', { name: 'Apply blur' })
    ).toBeDisabled();
  });

  it('keeps the recorded clues and the note for Claude under More', () => {
    renderEditor(checked(tour('Biology 7')));
    expect(screen.getByLabelText('Title')).toBeInTheDocument();
    expect(screen.getByLabelText('Tip')).toBeInTheDocument();
    expect(screen.queryByLabelText('Note for Claude')).toBeNull();
    expect(screen.queryByText('How the step finds its target')).toBeNull();
    openMore();
    expect(screen.getByLabelText('Note for Claude')).toBeInTheDocument();
    expect(
      screen.getByText('How the step finds its target')
    ).toBeInTheDocument();
  });

  it('undoes and redoes edits', () => {
    renderEditor(checked(tour('Biology 7')));
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Open Biology' },
    });
    expect(screen.getByLabelText('Title')).toHaveValue('Open Biology');
    fireEvent.click(undo);
    expect(screen.getByLabelText('Title')).toHaveValue('Open the course');
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByLabelText('Title')).toHaveValue('Open Biology');
  });

  it('keeps a check result through an undo', async () => {
    ext.protocol = 6;
    renderEditor(tour('Biology 7'));
    fireEvent.change(screen.getByLabelText('Tip'), {
      target: { value: 'Opens it.' },
    });
    const button = screen.getByRole('button', { name: 'Check tour' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalled());
    const runId = (ext.startWebTour.mock.calls[0] as unknown as string[])[3];
    act(() =>
      ext.onCheck?.({
        type: 'web-tour/check-step',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        result: 'found',
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText('Tip')).toHaveValue('');
    expect(main()).toHaveAttribute('data-state', 'publish');
  });

  it('adds a step after the selected one and selects it', () => {
    const set = checked(tour('Biology 7'));
    set.steps.push({ ...set.steps[0], id: 's2', label: 'Second' });
    renderEditor(set);
    fireEvent.click(screen.getByRole('button', { name: 'Add step' }));
    const rows = screen.getAllByTestId('tour-editor-step');
    expect(rows[0]).toHaveAttribute('data-step-id', 's1');
    expect(rows[1]).toHaveAttribute('aria-current', 'step');
    expect(rows[2]).toHaveAttribute('data-step-id', 's2');
    expect(screen.getByLabelText('Title')).toHaveValue('');
  });

  it('records from the selected step, keeping the recorded order', async () => {
    const set = checked(tour('Biology 7'));
    set.steps.push({ ...set.steps[0], id: 's2', label: 'Second' });
    renderEditor(set);
    fireEvent.click(screen.getByRole('button', { name: 'Record from here' }));
    expect(rec.connect).toHaveBeenCalled();
    const recorded = (id: string): RecordedWebStep => ({
      id,
      urlPattern: 'https://orono.schoology.com/home',
      action: 'click',
      locator: { role: 'button', name: id },
    });
    await act(() => rec.onStep?.(recorded('r1')) ?? Promise.resolve());
    await act(() => rec.onStep?.(recorded('r2')) ?? Promise.resolve());
    const saved = storage.saveWebTourDraft.mock.calls.at(-1)?.[0];
    expect(saved?.steps.map((st) => st.id)).toEqual(['s1', 'r1', 'r2', 's2']);
    expect(screen.getAllByTestId('tour-editor-step')[2]).toHaveAttribute(
      'aria-current',
      'step'
    );
  });

  it('deletes a step from its row menu and Undo puts it back in place', () => {
    const set = checked(tour('Biology 7'));
    set.steps.push({ ...set.steps[0], id: 's2', label: 'Second' });
    set.steps.push({ ...set.steps[0], id: 's3', label: 'Third' });
    renderEditor(set);
    fireEvent.click(rowItem(2, 'Delete step'));
    expect(rowIds()).toEqual(['s1', 's3']);
    expect(screen.getByTestId('tour-shell-notice')).toHaveTextContent(
      'Step 2 deleted.'
    );
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Renamed' },
    });
    fireEvent.click(
      within(screen.getByTestId('tour-shell-notice')).getByRole('button', {
        name: 'Undo',
      })
    );
    expect(rowIds()).toEqual(['s1', 's2', 's3']);
    expect(screen.queryByTestId('tour-shell-notice')).toBeNull();
    expect(screen.getByLabelText('Title')).toHaveValue('Second');
  });

  it('duplicates a step and adds one before or after from the row menu', () => {
    const set = checked(tour('Biology 7'));
    set.steps.push({ ...set.steps[0], id: 's2', label: 'Second' });
    renderEditor(set);
    fireEvent.click(rowItem(1, 'Duplicate'));
    expect(rowIds()).toHaveLength(3);
    expect(rowIds()[0]).toBe('s1');
    expect(rowIds()[2]).toBe('s2');
    expect(screen.getByLabelText('Title')).toHaveValue('Open the course');
    fireEvent.click(rowItem(1, 'Add step before'));
    expect(rowIds()[1]).toBe('s1');
    expect(screen.getAllByTestId('tour-editor-step')[0]).toHaveAttribute(
      'aria-current',
      'step'
    );
    fireEvent.click(rowItem(4, 'Add step after'));
    expect(rowIds()).toHaveLength(5);
    expect(rowIds()[3]).toBe('s2');
  });

  it('records after the step whose row menu asked, and says where steps go', async () => {
    const set = checked(tour('Biology 7'));
    set.steps.push({ ...set.steps[0], id: 's2', label: 'Second' });
    set.steps.push({ ...set.steps[0], id: 's3', label: 'Third' });
    renderEditor(set);
    fireEvent.click(rowItem(2, 'Record from here'));
    expect(rec.connect).toHaveBeenCalled();
    await act(
      () =>
        rec.onStep?.({
          id: 'r1',
          urlPattern: 'https://orono.schoology.com/home',
          action: 'click',
          locator: { role: 'button', name: 'r1' },
        }) ?? Promise.resolve()
    );
    expect(rowIds()).toEqual(['s1', 's2', 'r1', 's3']);
  });

  it('records on the site after the step asked for, lands each step there, and says how many were added', async () => {
    ext.protocol = 18;
    rec.link = 'connected';
    const set = checked(tour('Biology 7'));
    set.steps.push({ ...set.steps[0], id: 's2', label: 'Second' });
    set.steps.push({ ...set.steps[0], id: 's3', label: 'Third' });
    renderEditor(set);
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(rowItem(2, 'Record from here'));
    expect(rec.record).toHaveBeenCalledWith('https://orono.schoology.com/', 2);
    expect(rec.connect).not.toHaveBeenCalled();
    expect(
      screen.getByText('Recording on the site. New steps go after step 2.')
    ).toBeInTheDocument();
    const recorded = (id: string): RecordedWebStep => ({
      id,
      urlPattern: 'https://orono.schoology.com/home',
      action: 'click',
      locator: { role: 'button', name: id },
    });
    await act(() => rec.onStep?.(recorded('r1')) ?? Promise.resolve());
    await act(() => rec.onStep?.(recorded('r2')) ?? Promise.resolve());
    expect(rowIds()).toEqual(['s1', 's2', 'r1', 'r2', 's3']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(rowIds()).toEqual(['s1', 's2', 's3']);
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(rowIds()).toEqual(['s1', 's2', 'r1', 'r2', 's3']);
    await act(() => rec.onStep?.(recorded('r3')) ?? Promise.resolve());
    expect(rowIds()).toEqual(['s1', 's2', 'r1', 'r2', 'r3', 's3']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(rowIds()).toEqual(['s1', 's2', 'r1', 'r2', 's3']);
    act(() => rec.onRecordEnded?.(2, false));
    expect(screen.getByTestId('web-tour-status')).toHaveTextContent(
      '2 steps added.'
    );
    expect(screen.queryByText(/Recording on the site/)).not.toBeInTheDocument();
    const marked = () =>
      screen
        .getAllByTestId('tour-editor-step')
        .filter((r) => r.hasAttribute('data-highlighted'))
        .map((r) => r.getAttribute('data-step-id'));
    expect(marked()).toEqual(['r1', 'r2']);
    fireEvent.click(screen.getByRole('button', { name: /Second/ }));
    expect(marked()).toEqual([]);
  });

  it('stops saying it is recording on the site once the link to the extension is gone', async () => {
    ext.protocol = 18;
    rec.link = 'connected';
    const view = renderEditor(checked(tour('Biology 7')));
    await waitFor(() =>
      expect(screen.getByTestId('tour-shell-check')).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Record from here' }));
    expect(screen.getByText(/Recording on the site/)).toBeInTheDocument();
    rec.link = 'off';
    view.rerender(
      <DashboardContext.Provider
        value={
          { rosters: [] } as unknown as React.ContextType<
            typeof DashboardContext
          >
        }
      >
        <WebTourEditor
          initial={checked(tour('Biology 7'))}
          onClose={() => undefined}
        />
      </DashboardContext.Provider>
    );
    expect(screen.queryByText(/Recording on the site/)).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Record from here' })
    ).toBeInTheDocument();
  });

  it('does not fold a later save into the Undo of a recording whose link dropped', async () => {
    ext.protocol = 18;
    rec.link = 'connected';
    const set = checked(tour('Biology 7'));
    const view = renderEditor(set);
    await waitFor(() =>
      expect(screen.getByTestId('tour-shell-check')).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Record from here' }));
    const recorded = (id: string): RecordedWebStep => ({
      id,
      urlPattern: 'https://orono.schoology.com/home',
      action: 'click',
      locator: { role: 'button', name: id },
    });
    await act(() => rec.onStep?.(recorded('r1')) ?? Promise.resolve());
    rec.link = 'off';
    view.rerender(
      <DashboardContext.Provider
        value={
          { rosters: [] } as unknown as React.ContextType<
            typeof DashboardContext
          >
        }
      >
        <WebTourEditor initial={set} onClose={() => undefined} />
      </DashboardContext.Provider>
    );
    await act(() => rec.onStep?.(recorded('r2')) ?? Promise.resolve());
    expect(rowIds()).toEqual(['s1', 'r1', 'r2']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(rowIds()).toEqual(['s1', 'r1']);
  });

  it('falls back to the side panel, and says so, for a tour with no page to open yet', async () => {
    ext.protocol = 18;
    rec.connect.mockImplementationOnce(() => {
      rec.link = 'connected';
    });
    const empty: GuidedLearningSet = { ...tour('Biology 7'), steps: [] };
    renderEditor(empty);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record steps' }));
    expect(rec.record).not.toHaveBeenCalled();
    expect(rec.connect).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: 'Stop receiving steps' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/open the Spartboard extension/)
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Stop receiving steps' })
    );
    expect(rec.disconnect).toHaveBeenCalled();
  });

  it('checks again by itself after a step is fixed from the site, and counts the fix in the closing line', async () => {
    ext.protocol = 20;
    renderEditor(tour('Biology 7'));
    const button = screen.getByRole('button', { name: 'Check tour' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    expect(rec.connect).toHaveBeenCalledTimes(1);
    act(() => rec.onRecheck?.());
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(2));
    const runId = (ext.startWebTour.mock.calls[1] as unknown as string[])[3];
    act(() =>
      ext.onCheck?.({
        type: 'web-tour/check-step',
        setId: 't1',
        runId,
        stepIndex: 0,
        stepId: 's1',
        result: 'found',
      })
    );
    act(() =>
      ext.onCheck?.({
        type: 'web-tour/check-end',
        setId: 't1',
        runId,
        stepIndex: 0,
        done: true,
      })
    );
    expect(
      screen.getByText('All 1 step found. 1 fixed on the site.')
    ).toBeInTheDocument();
  });

  it('says how many steps a finished check did not find', async () => {
    ext.protocol = 6;
    const set = tour('Biology 7');
    set.steps.push({ ...set.steps[0], id: 's2', label: 'Second' });
    renderEditor(set);
    const button = screen.getByRole('button', { name: 'Check tour' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalled());
    const runId = (ext.startWebTour.mock.calls[0] as unknown as string[])[3];
    for (const [stepId, result] of [
      ['s1', 'found'],
      ['s2', 'none'],
    ] as const)
      act(() =>
        ext.onCheck?.({
          type: 'web-tour/check-step',
          setId: 't1',
          runId,
          stepIndex: 0,
          stepId,
          result,
        })
      );
    act(() =>
      ext.onCheck?.({
        type: 'web-tour/check-end',
        setId: 't1',
        runId,
        stepIndex: 1,
        done: true,
      })
    );
    expect(screen.getByText('1 of 2 steps found.')).toBeInTheDocument();
    expect(rec.connect).not.toHaveBeenCalled();
  });

  const selectRow = (index: number) =>
    fireEvent.click(
      within(screen.getAllByTestId('tour-editor-step')[index]).getAllByRole(
        'button'
      )[0]
    );
  const twoSteps = () => {
    const set = checked(tour('Biology 7'));
    set.steps.push({ ...set.steps[0], id: 's2', label: 'Second' });
    return set;
  };
  const sentTour = (call = 0) =>
    (
      ext.startWebTour.mock.calls[call] as unknown as [
        { stopAt?: number; fastTo?: number; press?: unknown },
      ]
    )[0];

  it('plays the tour up to a later step before fixing it, and only opens the page for the first step', async () => {
    ext.protocol = 21;
    renderEditor(twoSteps());
    await waitFor(() => expect(main()).toBeEnabled());
    selectRow(1);
    fireEvent.click(screen.getByRole('button', { name: 'Fix on site' }));
    expect(rec.repick).toHaveBeenLastCalledWith('s2', {
      url: 'https://orono.schoology.com/',
      n: 2,
      retake: false,
      play: true,
    });
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    expect(sentTour()).toMatchObject({ stopAt: 1, press: { s1: '', s2: '' } });
    expect(screen.getByTestId('web-tour-status')).toHaveTextContent(
      'Playing the tour up to step 2 on the site.'
    );
    expect(storage.setWebTourCheckRun).not.toHaveBeenCalled();

    selectRow(0);
    fireEvent.click(screen.getByRole('button', { name: 'Fix on site' }));
    expect(rec.repick).toHaveBeenLastCalledWith('s1', {
      url: 'https://orono.schoology.com/',
      n: 1,
      retake: false,
    });
    expect(ext.startWebTour).toHaveBeenCalledTimes(1);
  });

  it('opens the step page after all when the tour cannot be played', async () => {
    ext.protocol = 21;
    ext.startWebTour.mockResolvedValueOnce({ ok: false, tabId: 0 });
    renderEditor(twoSteps());
    await waitFor(() => expect(main()).toBeEnabled());
    selectRow(1);
    fireEvent.click(screen.getByRole('button', { name: 'Fix on site' }));
    await waitFor(() =>
      expect(rec.repick).toHaveBeenLastCalledWith('s2', {
        url: 'https://orono.schoology.com/',
        n: 2,
        retake: false,
      })
    );
  });

  it('plays the tour to where a recording starts, to the end when it starts after the last step', async () => {
    ext.protocol = 21;
    rec.link = 'connected';
    renderEditor(twoSteps());
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(rowItem(1, 'Record from here'));
    expect(rec.record).toHaveBeenLastCalledWith(
      'https://orono.schoology.com/',
      1,
      'play'
    );
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    expect(sentTour().stopAt).toBe(1);
    fireEvent.click(
      screen.getByRole('button', { name: 'Stop receiving steps' })
    );
    fireEvent.click(rowItem(2, 'Record from here'));
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(2));
    expect(sentTour(1).stopAt).toBe(2);
  });

  const threeSteps = () => {
    const set = twoSteps();
    set.steps.push({ ...set.steps[0], id: 's3', label: 'Third' });
    return set;
  };
  const sentIndex = (call: number) =>
    (ext.startWebTour.mock.calls[call] as unknown as number[])[2];
  const fixRow = (index: number) => {
    selectRow(index);
    fireEvent.click(screen.getByRole('button', { name: 'Fix on site' }));
  };
  const repicked = (id: string): RecordedWebStep => ({
    id,
    urlPattern: 'https://orono.schoology.com/home',
    action: 'click',
    locator: { role: 'button', name: id },
  });

  it('resumes from where the last fix left the site instead of playing from the start', async () => {
    ext.protocol = 22;
    renderEditor(threeSteps());
    await waitFor(() => expect(main()).toBeEnabled());
    fixRow(1);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    expect(sentTour(0)).toMatchObject({ stopAt: 1 });
    expect(sentTour(0)).not.toHaveProperty('resume');
    expect(sentIndex(0)).toBe(0);
    await act(() => rec.onRepicked?.(repicked('s2')) ?? Promise.resolve());
    fixRow(2);
    expect(rec.repick).toHaveBeenLastCalledWith('s3', {
      url: 'https://orono.schoology.com/',
      n: 3,
      retake: false,
      keep: true,
    });
    expect(ext.startWebTour).toHaveBeenCalledTimes(1);
  });

  it('does not take the site to be after a step picked on the way to another', async () => {
    ext.protocol = 22;
    const set = threeSteps();
    set.steps.push({ ...set.steps[0], id: 's4', label: 'Fourth' });
    renderEditor(set);
    await waitFor(() => expect(main()).toBeEnabled());
    fixRow(3);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    await act(() => rec.onRepicked?.(repicked('s2')) ?? Promise.resolve());
    fixRow(2);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(2));
    expect(rec.repick).toHaveBeenLastCalledWith(
      's3',
      expect.objectContaining({ play: true })
    );
    expect(sentTour(1)).not.toHaveProperty('resume');
    expect(sentIndex(1)).toBe(0);
  });

  it('drops the written marker once Fix on site records the step', async () => {
    ext.protocol = 22;
    const set = threeSteps();
    const web = set.steps[1].web;
    if (!web) throw new Error('no web');
    set.steps[1] = { ...set.steps[1], web: { ...web, written: true } };
    renderEditor(set);
    await waitFor(() => expect(main()).toBeEnabled());
    await act(() => rec.onRepicked?.(repicked('s2')) ?? Promise.resolve());
    const saved = lastSaved()?.steps[1].web;
    expect(saved?.locator).toEqual({ role: 'button', name: 's2' });
    expect(saved).not.toHaveProperty('written');
  });

  it('resumes part-way when the step asked for is further on, and plays from the start after Start over', async () => {
    ext.protocol = 22;
    const set = threeSteps();
    set.steps.push({ ...set.steps[0], id: 's4', label: 'Fourth' });
    renderEditor(set);
    await waitFor(() => expect(main()).toBeEnabled());
    fixRow(1);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    act(() => rec.onFixEnded?.('s2', 'cancelled'));
    fixRow(3);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(2));
    expect(sentTour(1)).toMatchObject({ stopAt: 3, resume: true });
    expect(sentIndex(1)).toBe(1);
    act(() => rec.onRestart?.());
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(3));
    expect(sentTour(2)).toMatchObject({ stopAt: 3 });
    expect(sentTour(2)).not.toHaveProperty('resume');
    expect(sentIndex(2)).toBe(0);
  });

  it('never resumes after a check, which leaves the site somewhere else', async () => {
    ext.protocol = 22;
    renderEditor(threeSteps());
    await waitFor(() => expect(main()).toBeEnabled());
    fixRow(1);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    act(() => rec.onFixEnded?.('s2', 'cancelled'));
    fireEvent.click(main());
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(2));
    fixRow(2);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(3));
    expect(sentTour(2)).not.toHaveProperty('resume');
    expect(sentIndex(2)).toBe(0);
  });

  it('plays from the start on an extension that cannot resume', async () => {
    ext.protocol = 21;
    renderEditor(threeSteps());
    await waitFor(() => expect(main()).toBeEnabled());
    fixRow(1);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    act(() => rec.onFixEnded?.('s2', 'cancelled'));
    fixRow(2);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(2));
    expect(sentTour(1)).not.toHaveProperty('resume');
    expect(sentIndex(1)).toBe(0);
  });

  it('checks from a step by hurrying through the ones before it, as a full check', async () => {
    ext.protocol = 21;
    renderEditor(twoSteps());
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Actions for step 1' }));
    expect(
      screen.queryByRole('menuitem', { name: 'Check from here' })
    ).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });
    fireEvent.click(rowItem(2, 'Check from here'));
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    expect(sentTour()).toMatchObject({ fastTo: 1 });
    expect(sentTour().stopAt).toBeUndefined();
    expect((ext.startWebTour.mock.calls[0] as unknown as string[])[3]).toEqual(
      expect.any(String)
    );
    expect(storage.setWebTourCheckRun).toHaveBeenCalled();
  });

  it('offers no Check from here on a Message step with no site step after it', async () => {
    ext.protocol = 21;
    const set = twoSteps();
    set.steps.push({ ...set.steps[0], id: 'm', message: true, web: undefined });
    renderEditor(set);
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Actions for step 3' }));
    expect(
      screen.queryByRole('menuitem', { name: 'Check from here' })
    ).toBeNull();
  });

  it('says in one sentence what to do next, from first words to Publish', async () => {
    ext.protocol = 6;
    const next = () => screen.queryByTestId('web-tour-next-step');
    const unchecked = tour('Biology 7');
    const view = renderEditor(unchecked);
    await waitFor(() =>
      expect(next()).toHaveTextContent(
        'Press Check tour to try every step on the website.'
      )
    );
    view.unmount();

    const failed: GuidedLearningSet = {
      ...unchecked,
      webTourChecked: {
        by: 'admin-1',
        at: 1,
        sig: targetsSignature(unchecked),
        results: { s1: 'none' },
      },
    };
    const second = renderEditor(failed);
    expect(next()).toHaveTextContent(
      'Step 1 needs fixing. Open it and press Fix on site.'
    );
    second.unmount();

    const wordless = checked(tour('Biology 7'));
    wordless.steps[0] = { ...wordless.steps[0], label: '', text: '' };
    const third = renderEditor(wordless);
    expect(next()).toHaveTextContent(
      'Some steps have no words yet. Press Write text.'
    );
    third.unmount();

    renderEditor(checked(tour('Biology 7')));
    await waitFor(() =>
      expect(next()).toHaveTextContent('Every step was found. Press Publish.')
    );
  });

  it('says nothing next for an empty tour, where the stage already does', () => {
    renderEditor({ ...tour('Biology 7'), steps: [] });
    expect(screen.queryByTestId('web-tour-next-step')).toBeNull();
  });

  it('keeps a Check tour button once the tour has passed its check', async () => {
    ext.protocol = 6;
    renderEditor(checked(tour('Biology 7')));
    expect(main()).toHaveAttribute('data-state', 'publish');
    const again = screen.getByTestId('tour-shell-check');
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(again);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
  });

  it('starts the check by itself when the list asked for one', async () => {
    ext.protocol = 6;
    renderEditor(tour('Biology 7'), true);
    await waitFor(() => expect(ext.startWebTour).toHaveBeenCalledTimes(1));
    expect((ext.startWebTour.mock.calls[0] as unknown as string[])[1]).toBe(
      'https://orono.schoology.com/'
    );
  });

  it('starts no check by itself when opened to edit', async () => {
    ext.protocol = 6;
    renderEditor(tour('Biology 7'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Check tour' })).toBeEnabled()
    );
    expect(ext.startWebTour).not.toHaveBeenCalled();
  });

  it('moves the main button from Write text to Check tour', () => {
    const set = tour('Biology 7');
    set.steps[0] = { ...set.steps[0], label: '' };
    renderEditor(set);
    expect(main()).toHaveAttribute('data-state', 'write');
    expect(main()).toHaveAttribute(
      'data-tour',
      'web-tour-editor.write-with-claude'
    );
    expect(statusLine()).toHaveTextContent('1 step needs text');
    expect(screen.getByText('Needs text')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Open the course' },
    });
    expect(main()).toHaveAttribute('data-state', 'check');
    expect(main()).toHaveAttribute('data-tour', 'web-tour-editor.check');
  });

  it('copies the link and duplicates from the menu', async () => {
    renderEditor(checked(tour('Biology 7')));
    fireEvent.click(menuItem('Copy link'));
    expect(await screen.findByText('Link copied.')).toBeInTheDocument();
    fireEvent.click(menuItem('Duplicate'));
    await waitFor(() =>
      expect(storage.duplicateWebTourDraft).toHaveBeenCalled()
    );
    expect(
      await screen.findByRole('heading', { name: 'Schoology materials (Copy)' })
    ).toBeInTheDocument();
  });

  it('copies a prompt for the Claude connector, for the tour or one step', async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    renderEditor(checked(tour('Biology 7')));
    fireEvent.click(menuItem('Copy for Claude'));
    expect(
      await screen.findByText('Saved. Prompt copied for Claude.')
    ).toBeInTheDocument();
    const whole = writeText.mock.calls[0][0];
    expect(whole).toContain(
      'my Spartboard web tour "Schoology materials" (set_id: t1)'
    );
    expect(whole).toContain('Fetch it first with get_web_tour.');
    fireEvent.click(screen.getByTestId('web-tour-step-copy-for-claude'));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls[1][0]).toContain('step 1 ("Open the course")');
    expect(writeText.mock.calls[1][0]).toContain('its id, s1,');
  });

  it('never says Saved when the draft save failed', async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    storage.saveWebTourDraft.mockRejectedValue(new Error('offline'));
    renderEditor(checked(tour('Biology 7')));
    fireEvent.change(screen.getByDisplayValue('Open the course'), {
      target: { value: 'Open your course' },
    });
    await waitFor(() => expect(storage.saveWebTourDraft).toHaveBeenCalled(), {
      timeout: 2000,
    });
    fireEvent.click(menuItem('Copy for Claude'));
    expect(
      await screen.findByText("Couldn't save. Nothing was copied.")
    ).toBeInTheDocument();
    expect(writeText).not.toHaveBeenCalled();
    storage.saveWebTourDraft.mockResolvedValue(undefined);
  });

  it('hides Copy for Claude without the Claude connector', () => {
    auth.connector = false;
    renderEditor(checked(tour('Biology 7')));
    fireEvent.click(screen.getByTestId('tour-shell-menu'));
    expect(
      screen.queryByRole('menuitem', { name: 'Copy for Claude' })
    ).toBeNull();
    expect(screen.queryByTestId('web-tour-step-copy-for-claude')).toBeNull();
    expect(
      screen.getByRole('menuitem', { name: 'Rewrite all with Claude' })
    ).toBeInTheDocument();
  });

  it("loads Claude's saved changes, and Undo puts the old words back", async () => {
    const set = checked(tour('Biology 7'));
    renderEditor(set);
    expect(storage.watchWebTourDraft).toHaveBeenCalledWith(
      't1',
      expect.any(Function)
    );
    const fromClaude: GuidedLearningSet = {
      ...set,
      updatedAt: 5,
      steps: [{ ...set.steps[0], label: 'Open your course' }],
    };
    act(() => auth.onSaved?.(fromClaude));
    expect(
      await screen.findByText(
        'Loaded new changes to this tour. Undo brings back yours.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('Open your course')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 1000));
    expect(storage.saveWebTourDraft).not.toHaveBeenCalled();
    act(() => auth.onSaved?.(fromClaude));
    fireEvent.click(screen.getByRole('button', { name: /^undo$/i }));
    expect(await screen.findByText('Open the course')).toBeInTheDocument();
  });

  it("loads another author's save instead of overwriting it, and Undo brings back the edit", async () => {
    const set = checked(tour('Biology 7'));
    const theirs: GuidedLearningSet = {
      ...set,
      updatedAt: 9,
      updatedByName: 'Sam Roe',
      updatedByAt: 9,
      steps: [{ ...set.steps[0], label: 'Open their course' }],
    };
    storage.saveWebTourDraft.mockRejectedValueOnce(
      new storage.WebTourSaveConflict()
    );
    storage.loadWebTourDraft.mockResolvedValue(theirs);
    renderEditor(set);
    fireEvent.change(screen.getByDisplayValue('Open the course'), {
      target: { value: 'Open your course' },
    });
    expect(
      await screen.findByText(
        "Loaded Sam Roe's changes to this tour. Undo brings back yours.",
        undefined,
        { timeout: 2000 }
      )
    ).toBeInTheDocument();
    expect(storage.saveWebTourDraft).toHaveBeenCalledWith(
      expect.objectContaining({ id: 't1' }),
      { base: set.updatedAt }
    );
    expect(screen.getByDisplayValue('Open their course')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^undo$/i }));
    expect(
      await screen.findByDisplayValue('Open your course')
    ).toBeInTheDocument();
    storage.loadWebTourDraft.mockReset();
  });
});

const captured = (set: GuidedLearningSet): GuidedLearningSet => ({
  ...set,
  steps: set.steps.map((st) =>
    st.web
      ? {
          ...st,
          web: {
            ...st.web,
            picture: {
              path: 'web_tour_pictures/t1/a.jpg',
              w: 800,
              h: 400,
              cssW: 640,
              target: { x: 0.45, y: 0.45, w: 0.1, h: 0.1 },
              original: {
                path: 'web_tour_pictures/t1/full.jpg',
                w: 1600,
                h: 800,
                crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
              },
            },
          },
        }
      : st
  ),
});

const lastSaved = () => storage.saveWebTourDraft.mock.calls.at(-1)?.[0];
const savedPicture = () => lastSaved()?.steps[0].web?.picture;

const openTool = async (name: string) => {
  fireEvent.click(
    await screen.findByRole('button', { name: 'Select picture' })
  );
  fireEvent.click(
    within(screen.getByRole('toolbar', { name: 'Picture tools' })).getByRole(
      'button',
      { name }
    )
  );
};

const sized = (el: Element, w = 100, h = 100) => {
  el.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h }) as DOMRect;
  (el as Element & { setPointerCapture: () => void }).setPointerCapture = () =>
    undefined;
};

describe('WebTourEditor picture tools (E5)', () => {
  beforeEach(() => {
    let n = 0;
    storage.uploadWebTourPicture.mockImplementation(() =>
      Promise.resolve(`web_tour_pictures/t1/up${++n}.jpg`)
    );
  });

  it('shows every tool only once the picture is selected', async () => {
    renderEditor(checked(captured(tour('Biology 7'))));
    expect(screen.queryByRole('button', { name: 'Crop' })).toBeNull();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Select picture' })
    );
    const tools = screen.getByRole('toolbar', { name: 'Picture tools' });
    for (const name of [
      'Crop',
      'Mark up',
      'Blur',
      'Retake',
      'Replace',
      'Remove picture',
    ])
      expect(within(tools).getByRole('button', { name })).toBeTruthy();
  });

  it('re-crops from the capture and keeps the ring on the same spot', async () => {
    renderEditor(checked(captured(tour('Biology 7'))));
    await openTool('Crop');
    expect(
      screen.getByText(/The whole screen from the recording is shown/)
    ).toBeInTheDocument();
    const area = screen.getByRole('group', {
      name: 'Drag the crop or its corners',
    });
    sized(area);
    fireEvent.pointerDown(screen.getByTestId('web-crop-handle-se'), {
      clientX: 75,
      clientY: 75,
      pointerId: 1,
    });
    fireEvent.pointerMove(area, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(area, { clientX: 100, clientY: 100, pointerId: 1 });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Apply crop' })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Apply crop' }));
    await waitFor(() =>
      expect(savedPicture()?.path).toBe('web_tour_pictures/t1/up1.jpg')
    );
    const pic = savedPicture();
    expect(pic?.original?.crop).toEqual({ x: 0.25, y: 0.25, w: 0.75, h: 0.75 });
    expect(pic?.target?.x).toBeCloseTo(0.3, 6);
    expect(pic?.target?.w).toBeCloseTo(0.05 / 0.75, 6);
  });

  it('explains that an older step can only crop tighter', async () => {
    renderEditor(checked(withPicture(tour('Biology 7'))));
    await openTool('Crop');
    expect(screen.getByText(/can only be cropped tighter/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply crop' })).toBeDisabled();
  });

  it('blurs the capture too, so a later re-crop never shows what was hidden', async () => {
    renderEditor(checked(captured(tour('Biology 7'))));
    await openTool('Blur');
    await waitFor(() =>
      expect(screen.getByTestId('web-stage-blur').firstChild).toBeTruthy()
    );
    const area = screen.getByRole('img', { name: /Drag across what to blur/ });
    sized(area);
    fireEvent.pointerDown(area, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(area, { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(area, { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Apply blur' }));
    await waitFor(() =>
      expect(storage.uploadWebTourPicture).toHaveBeenCalledTimes(2)
    );
    await waitFor(() =>
      expect(savedPicture()?.original?.path).toBe(
        'web_tour_pictures/t1/up2.jpg'
      )
    );
    expect(savedPicture()?.path).toBe('web_tour_pictures/t1/up1.jpg');
    expect(storage.loadWebTourPicture).toHaveBeenCalledWith(
      'web_tour_pictures/t1/full.jpg'
    );
  });

  it('draws a box, undoes and redoes it, and deletes it from the keyboard', async () => {
    renderEditor(checked(withPicture(tour('Biology 7'))));
    await openTool('Mark up');
    fireEvent.click(screen.getByRole('radio', { name: 'Box' }));
    const surface = screen.getByRole('application', {
      name: /Markup on the picture/,
    });
    sized(surface);
    fireEvent.pointerDown(surface, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(surface, { clientX: 60, clientY: 40, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 60, clientY: 40, pointerId: 1 });
    expect(screen.getAllByTestId('web-markup-shape')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryAllByTestId('web-markup-shape')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    const shape = screen.getByTestId('web-markup-shape');
    expect(Number(shape.getAttribute('width'))).toBeCloseTo(5);
    fireEvent.pointerDown(shape, { clientX: 30, clientY: 20, pointerId: 2 });
    fireEvent.pointerUp(surface, { clientX: 30, clientY: 20, pointerId: 2 });
    fireEvent.keyDown(surface, { key: 'Delete' });
    expect(screen.queryAllByTestId('web-markup-shape')).toHaveLength(0);
    expect(storage.uploadWebTourPicture).not.toHaveBeenCalled();
  });

  it('places numbered markers in order', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderEditor(checked(withPicture(tour('Biology 7'))));
      await openTool('Mark up');
      fireEvent.click(screen.getByRole('radio', { name: 'Number' }));
      const surface = screen.getByRole('application', {
        name: /Markup on the picture/,
      });
      sized(surface);
      fireEvent.pointerDown(surface, {
        clientX: 20,
        clientY: 20,
        pointerId: 1,
      });
      fireEvent.pointerDown(surface, {
        clientX: 60,
        clientY: 60,
        pointerId: 2,
      });
      await vi.advanceTimersByTimeAsync(1000);
      expect(
        savedPicture()?.markup?.map((m) => (m.kind === 'number' ? m.n : 0))
      ).toEqual([1, 2]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retakes only the picture, keeping the target and markup', async () => {
    ext.protocol = 3;
    const set = checked(withPicture(tour('Biology 7')));
    const web = set.steps[0].web;
    if (!web?.picture) throw new Error('no picture');
    set.steps[0] = {
      ...set.steps[0],
      web: {
        ...web,
        picture: {
          ...web.picture,
          markup: [{ id: 'n', kind: 'number', x: 0.5, y: 0.5, n: 1 }],
        },
      },
    };
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderEditor(set);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Select picture' })
    );
    const retake = within(
      screen.getByRole('toolbar', { name: 'Picture tools' })
    ).getByRole('button', { name: 'Retake' });
    await waitFor(() => expect(retake).toBeEnabled());
    fireEvent.click(retake);
    expect(rec.repick).toHaveBeenCalledWith('s1');
    await act(
      () =>
        rec.onRepicked?.({
          id: 's1',
          urlPattern: 'https://elsewhere.example/x',
          action: 'click',
          locator: { role: 'button', name: 'Other' },
          picture: { dataUrl: 'data:image/jpeg;base64,AAAA', w: 50, h: 40 },
        }) ?? Promise.resolve()
    );
    const saved = lastSaved()?.steps[0].web;
    expect(saved?.locator).toEqual({ role: 'link', name: 'Biology 7' });
    expect(saved?.urlPattern).toBe(
      'https://orono.schoology.com/course/*/materials'
    );
    expect(saved?.picture?.w).toBe(50);
    expect(saved?.picture?.markup).toHaveLength(1);
    open.mockRestore();
  });

  it('replaces the picture through the shared image picker', async () => {
    renderEditor(checked(captured(tour('Biology 7'))));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Select picture' })
    );
    expect(screen.queryByTestId('web-picture-replace-file')).toBeNull();
    const replace = screen.getByRole('button', { name: 'Replace' });
    expect(replace).toHaveAttribute(
      'data-tour',
      'web-tour-editor.picture-replace'
    );
    fireEvent.click(replace);
    const panel = await screen.findByRole('dialog', { name: 'Replace' });
    expect(panel).toBeInTheDocument();
    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"][accept="image/png,image/jpeg,image/webp"]'
    );
    if (!input) throw new Error('no picker file input');
    const file = new File(['x'], 'shot.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() =>
      expect(savedPicture()).toEqual({
        path: 'web_tour_pictures/t1/up1.jpg',
        w: 300,
        h: 200,
      })
    );
  });

  it('reports a picture change at publish, against the published copy', async () => {
    const published = checked(withPicture(tour('Biology 7')));
    live.tour = { set: published, publishedAt: 5 };
    const marked = checked(withPicture(tour('Biology 7')));
    const web = marked.steps[0].web;
    if (!web?.picture) throw new Error('no picture');
    marked.steps[0] = {
      ...marked.steps[0],
      web: {
        ...web,
        picture: {
          ...web.picture,
          markup: [{ id: 'b', kind: 'box', x: 0.1, y: 0.1, w: 0.3, h: 0.3 }],
        },
      },
    };
    marked.webPicturesChecked = {
      by: 'admin-1',
      at: 1,
      sig: picturesSignature(published),
    };
    renderEditor(marked);
    fireEvent.click(main());
    expect(
      await screen.findByTestId('publish-check-changed')
    ).toHaveTextContent("Step 1's picture changed since the last publish.");
  });
});

describe('WebTourEditor conditions (E6)', () => {
  it('edits showWhen and doneWhen under More, and a condition expires the check', () => {
    renderEditor(checked(tour('Biology 7')));
    expect(main()).toHaveAttribute('data-state', 'publish');
    openMore();
    fireEvent.change(screen.getByLabelText('Show only when'), {
      target: { value: 'target' },
    });
    expect(main()).toHaveAttribute('data-state', 'check');
    expect(screen.getByText('Only if it appears')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Move on when'), {
      target: { value: 'url' },
    });
    expect(screen.getByLabelText('Page address')).toHaveValue(
      'https://orono.schoology.com/course/*/materials'
    );
  });

  it('flags a page condition that can never hold', () => {
    renderEditor(checked(tour('Biology 7')));
    openMore();
    fireEvent.change(screen.getByLabelText('Show only when'), {
      target: { value: 'url' },
    });
    fireEvent.change(screen.getByLabelText('Page address'), {
      target: { value: 'https://other.example/*' },
    });
    expect(
      screen.getByText('Never plays: the address is on another site')
    ).toBeInTheDocument();
  });
});

describe('WebTourEditor markup and crop guides', () => {
  beforeEach(() => {
    let n = 0;
    storage.uploadWebTourPicture.mockImplementation(() =>
      Promise.resolve(`web_tour_pictures/t1/up${++n}.jpg`)
    );
  });

  it('numbers markers in order, closes the gap on delete, and undo brings the numbers back', async () => {
    renderEditor(checked(withPicture(tour('Biology 7'))));
    await openTool('Mark up');
    fireEvent.click(screen.getByRole('radio', { name: 'Number' }));
    const surface = screen.getByRole('application', {
      name: /Markup on the picture/,
    });
    sized(surface);
    for (const [x, id] of [
      [20, 1],
      [50, 2],
      [80, 3],
    ])
      fireEvent.pointerDown(surface, {
        clientX: x,
        clientY: 50,
        pointerId: id,
      });
    const numbers = () =>
      screen
        .getAllByTestId('tour-picture-markup')
        .flatMap((svg) => Array.from(svg.querySelectorAll('text')))
        .map((t) => t.textContent);
    expect(numbers()).toEqual(['1', '2', '3']);
    fireEvent.pointerDown(screen.getAllByTestId('web-markup-shape')[1], {
      clientX: 50,
      clientY: 50,
      pointerId: 9,
    });
    fireEvent.pointerUp(surface, { clientX: 50, clientY: 50, pointerId: 9 });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(numbers()).toEqual(['1', '2']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(numbers()).toEqual(['1', '2', '3']);
    fireEvent.pointerDown(surface, { clientX: 10, clientY: 10, pointerId: 10 });
    expect(numbers()).toEqual(['1', '2', '3', '4']);
  });

  it('shows the ring and a faint tip while marking up, with no dim', async () => {
    renderEditor(checked(captured(tour('Biology 7'))));
    await openTool('Mark up');
    const stage = screen.getByTestId('web-stage');
    expect(within(stage).getByTestId('web-stage-guide-ring')).toBeTruthy();
    expect(within(stage).getByTestId('tour-callout')).toBeTruthy();
    expect(within(stage).queryByTestId('tour-spotlight')).toBeNull();
  });

  it('shows the target while cropping and warns when the crop leaves it out', async () => {
    renderEditor(checked(captured(tour('Biology 7'))));
    await openTool('Crop');
    expect(screen.getByTestId('web-crop-target')).toBeTruthy();
    const area = screen.getByRole('group', {
      name: 'Drag the crop or its corners',
    });
    sized(area);
    fireEvent.pointerDown(screen.getByTestId('web-crop-handle-se'), {
      clientX: 75,
      clientY: 75,
      pointerId: 1,
    });
    fireEvent.pointerMove(area, { clientX: 32, clientY: 32, pointerId: 1 });
    fireEvent.pointerUp(area, { clientX: 32, clientY: 32, pointerId: 1 });
    expect(screen.getByTestId('web-crop-message')).toHaveTextContent(
      "The target is outside this crop, so the ring won't show."
    );
  });

  it('draws markup above the dim in the preview', async () => {
    const set = checked(captured(tour('Biology 7')));
    const web = set.steps[0].web;
    if (!web?.picture) throw new Error('no picture');
    set.steps[0] = {
      ...set.steps[0],
      web: {
        ...web,
        picture: {
          ...web.picture,
          markup: [{ id: 'b', kind: 'box', x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
        },
      },
    };
    renderEditor(set);
    const markup = await within(screen.getByTestId('web-stage')).findByTestId(
      'tour-picture-markup'
    );
    expect(markup.style.zIndex).toBe('13510');
  });

  it('lists changed pictures first in the publish check, every one in view', async () => {
    const published = checked(withPicture(tour('Biology 7')));
    published.steps.push({ ...published.steps[0], id: 's2' });
    live.tour = { set: published, publishedAt: 5 };
    const second = published.steps[1].web;
    if (!second) throw new Error('no web');
    const draft = checked({
      ...published,
      steps: [
        published.steps[0],
        {
          ...published.steps[1],
          web: {
            ...second,
            picture: { path: 'web_tour_pictures/t1/new.jpg', w: 10, h: 10 },
          },
        },
      ],
    });
    renderEditor(draft);
    fireEvent.click(main());
    const grid = await screen.findByTestId('publish-check-pictures');
    expect(grid.className).toContain('flex-wrap');
    expect(
      Array.from(grid.querySelectorAll('figcaption')).map((c) => c.textContent)
    ).toEqual(['Step 2, changed', 'Step 1']);
  });
});

describe('WebTourEditor Message steps', () => {
  const two = () => {
    const set = checked(tour('Biology 7'));
    set.steps.push({ ...set.steps[0], id: 's2', label: 'Second' });
    return checked(set);
  };
  const ids = () =>
    screen
      .getAllByTestId('tour-editor-step')
      .map((r) => r.getAttribute('data-step-id'));
  const addMessageButton = () =>
    within(screen.getByTestId('tour-shell-outline-foot')).getByRole('button', {
      name: 'Add a message',
    });
  const saved = async () => {
    await waitFor(() => expect(storage.saveWebTourDraft).toHaveBeenCalled(), {
      timeout: 3000,
    });
    return storage.saveWebTourDraft.mock.calls.at(-1)?.[0];
  };

  it('adds a message at the end, between steps and at the start, as a text-only card', async () => {
    renderEditor(two());
    const foot = within(screen.getByTestId('tour-shell-outline-foot'));
    fireEvent.click(foot.getByRole('button', { name: 'Add a message' }));
    expect(ids()).toHaveLength(3);
    const added = screen.getAllByTestId('tour-editor-step')[2];
    expect(added).toHaveAttribute('aria-current', 'step');
    const card = screen.getByTestId('tour-editor-card');
    expect(within(card).getByLabelText('Title')).toHaveValue('');
    expect(within(card).getByLabelText('Tip')).toBeInTheDocument();
    expect(within(card).queryByText('Fix on site')).toBeNull();
    expect(within(card).queryByText('Step type')).toBeNull();
    expect(within(card).queryByTestId('tour-step-more')).toBeNull();
    const gaps = screen.getAllByTestId('tour-editor-add-message-gap');
    expect(gaps).toHaveLength(3);
    fireEvent.click(within(gaps[1]).getByRole('button'));
    expect(ids()[1]).not.toBe('s2');
    expect(ids().slice(0, 1)).toEqual(['s1']);
    fireEvent.click(
      within(screen.getAllByTestId('tour-editor-add-message-gap')[0]).getByRole(
        'button'
      )
    );
    expect(ids()[1]).toBe('s1');
    expect(ids()).toHaveLength(5);
    expect((await saved())?.steps.filter((s) => s.message)).toHaveLength(3);
  });

  it('saves a message with its words and no target', async () => {
    renderEditor(two());
    fireEvent.click(addMessageButton());
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Now we move to Gemini' },
    });
    fireEvent.change(screen.getByLabelText('Tip'), {
      target: { value: 'Open gemini.google.com.' },
    });
    const message = (await saved())?.steps.at(-1);
    expect(message).toMatchObject({
      message: true,
      label: 'Now we move to Gemini',
      text: 'Open gemini.google.com.',
    });
    expect(message?.web).toBeUndefined();
    expect(screen.getByTestId('web-stage-message')).toHaveTextContent(
      'Now we move to Gemini'
    );
  });

  it('deletes a message', async () => {
    const set = two();
    set.steps.splice(1, 0, {
      ...set.steps[0],
      id: 'm1',
      label: 'Switching sites',
      message: true,
      web: undefined,
    });
    renderEditor(checked(set));
    expect(ids()).toEqual(['s1', 'm1', 's2']);
    fireEvent.click(screen.getByText('Switching sites'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete step' }));
    expect(ids()).toEqual(['s1', 's2']);
    expect((await saved())?.steps.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('keeps the check passing when a message is added, and counts it as found', () => {
    renderEditor(two());
    expect(publishButton()).toBeEnabled();
    fireEvent.click(addMessageButton());
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Welcome' },
    });
    fireEvent.change(screen.getByLabelText('Tip'), {
      target: { value: 'We start here.' },
    });
    expect(main()).toHaveAttribute('data-state', 'publish');
    expect(main()).toBeEnabled();
    expect(screen.getAllByTestId('tour-editor-step').at(-1)).toHaveAttribute(
      'data-status',
      'found'
    );
  });

  it('never asks Write with Claude for a message', () => {
    const set = two();
    set.steps.push({
      id: 'm1',
      xPct: 50,
      yPct: 50,
      imageIndex: 0,
      interactionType: 'tooltip',
      label: '',
      text: '',
      message: true,
    });
    renderEditor(checked(set));
    expect(main()).not.toHaveAttribute('data-state', 'write');
  });

  it('blocks Publish, saying why, when no step has a target', () => {
    const set = checked(tour('Biology 7'));
    set.steps = [
      {
        id: 'm1',
        xPct: 50,
        yPct: 50,
        imageIndex: 0,
        interactionType: 'tooltip',
        label: 'Hello',
        text: 'Welcome.',
        message: true,
      },
    ];
    renderEditor(set);
    expect(main()).toHaveAttribute('data-state', 'publish');
    expect(main()).toBeDisabled();
    expect(statusLine()).toHaveTextContent(
      'A tour needs a step with a website target'
    );
  });

  it('blocks Publish on an empty message', () => {
    const set = two();
    set.steps.push({
      id: 'm1',
      xPct: 50,
      yPct: 50,
      imageIndex: 0,
      interactionType: 'tooltip',
      label: '',
      text: '',
      message: true,
    });
    renderEditor(checked(set));
    expect(main()).toBeDisabled();
    expect(statusLine()).toHaveTextContent('A message is empty');
  });
});

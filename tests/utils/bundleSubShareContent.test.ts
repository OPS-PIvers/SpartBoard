import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import {
  bundleSubShareContent,
  subShareNeedsDrive,
} from '@/utils/bundleSubShareContent';
import { hashQuestionForTranslation } from '@/utils/quizTranslationHash';
import type {
  Dashboard,
  DrawableObject,
  QuizQuestion,
  QuizTranslation,
  WidgetData,
  WidgetType,
} from '@/types';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, ...path: string[]) => ({
    __path: path.join('/'),
  })),
  doc: vi.fn((_db: unknown, ...path: string[]) => ({
    __path: path.join('/'),
  })),
  getDocs: vi.fn(),
  getDoc: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({ db: { __mock: 'db' } }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const mockGetDocs = getDocs as Mock;
const mockGetDoc = getDoc as Mock;

const stroke = (id: string, z: number): DrawableObject =>
  ({ id, z, kind: 'pen' }) as unknown as DrawableObject;

const drawing = (id: string, migrated: boolean, pageIds: string[]) =>
  ({
    id,
    type: 'drawing' satisfies WidgetType,
    config: {
      subcollectionMigrated: migrated,
      pages: pageIds.map((pid) => ({ id: pid })),
    },
  }) as unknown as WidgetData;

const notebookWidget = (id: string, notebookId: string | null) =>
  ({
    id,
    type: 'smartNotebook' satisfies WidgetType,
    config: { activeNotebookId: notebookId },
  }) as unknown as WidgetData;

const notebookDoc = (id: string, fields: Record<string, unknown>) => ({
  id,
  exists: () => true,
  data: () => fields,
});

const customWidget = (id: string, customWidgetId: string | null) =>
  ({
    id,
    type: 'custom-widget' satisfies WidgetType,
    config: { customWidgetId },
  }) as unknown as WidgetData;

const customWidgetDoc = (id: string, fields: Record<string, unknown>) => ({
  id,
  exists: () => true,
  data: () => fields,
});

const projectsWidget = (id: string, projectId: string | null) =>
  ({
    id,
    type: 'projects' satisfies WidgetType,
    config: { projectId },
  }) as unknown as WidgetData;

const runDoc = (id: string, fields: Record<string, unknown>) => ({
  id,
  exists: () => true,
  data: () => fields,
});

const groupSnap = (groups: Record<string, unknown>[]) => ({
  docs: groups.map((g) => ({ id: g.id as string, data: () => g })),
});

const wallWidget = (id: string, activityId: string | null) =>
  ({
    id,
    type: 'activity-wall' satisfies WidgetType,
    config: { activeActivityId: activityId },
  }) as unknown as WidgetData;

const wallDoc = (id: string, fields: Record<string, unknown>) => ({
  id,
  exists: () => true,
  data: () => fields,
});

const flashcardsWidget = (id: string, presentSetId: string | null) =>
  ({
    id,
    type: 'flashcards' satisfies WidgetType,
    config: { presentSetId },
  }) as unknown as WidgetData;

const setDoc = (id: string, fields: Record<string, unknown>) => ({
  id,
  exists: () => true,
  data: () => fields,
});

const calendarWidget = (id: string, personalCalendarIds: string[]) =>
  ({
    id,
    type: 'calendar' satisfies WidgetType,
    config: { personalCalendarIds },
  }) as unknown as WidgetData;

const board = (id: string, name: string, widgets: WidgetData[]) =>
  ({ id, name, widgets }) as unknown as Dashboard;

describe('bundleSubShareContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bundles a migrated drawing page by page, in z order', async () => {
    mockGetDocs.mockImplementation((ref: { __path: string }) => {
      const objects = ref.__path.endsWith('p1/objects')
        ? [stroke('b', 2), stroke('a', 1)]
        : [stroke('c', 1)];
      return Promise.resolve({
        docs: objects.map((o) => ({ id: o.id, data: () => o })),
      });
    });

    const bundle = await bundleSubShareContent({
      hostUid: 'teacher-1',
      boards: [board('b1', 'Warm up', [drawing('w1', true, ['p1', 'p2'])])],
    });

    expect(bundle.failures).toEqual([]);
    expect(bundle.items).toHaveLength(1);
    expect(bundle.items[0].id).toBe('drawing_w1');
    expect(bundle.items[0].doc.payload).toEqual({
      pages: [
        { pageId: 'p1', objects: [stroke('a', 1), stroke('b', 2)] },
        { pageId: 'p2', objects: [stroke('c', 1)] },
      ],
    });
  });

  it('bundles the host canvas for a collaborator who draws on it', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    const synced = {
      ...board('b1', 'Warm up', [drawing('w1', true, ['p1'])]),
      linkedShareRole: 'collaborator',
      linkedShareHostUid: 'host',
      linkedShareHostDashboardId: 'host-board',
    } as Dashboard;
    const pathFor = async (collaboratorsShareCanvas: boolean) => {
      mockGetDocs.mockClear();
      await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [synced],
        collaboratorsShareCanvas,
      });
      return (mockGetDocs.mock.calls[0][0] as { __path: string }).__path;
    };

    expect(await pathFor(true)).toBe(
      'users/host/dashboards/host-board/drawings/w1/pages/p1/objects'
    );
    expect(await pathFor(false)).toBe(
      'users/teacher-1/dashboards/b1/drawings/w1/pages/p1/objects'
    );
  });

  it('skips a drawing that has not migrated to the subcollection', async () => {
    const bundle = await bundleSubShareContent({
      hostUid: 'teacher-1',
      boards: [board('b1', 'Warm up', [drawing('w1', false, ['p1'])])],
    });

    expect(bundle.items).toEqual([]);
    expect(mockGetDocs).not.toHaveBeenCalled();
  });

  it('reads from the teacher’s own account, not the caller’s', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });

    await bundleSubShareContent({
      hostUid: 'teacher-1',
      boards: [board('b1', 'Warm up', [drawing('w1', true, ['p1'])])],
    });

    const firstRef = (collection as Mock).mock.results[0].value as {
      __path: string;
    };
    expect(firstRef.__path).toBe(
      'users/teacher-1/dashboards/b1/drawings/w1/pages/p1/objects'
    );
  });

  it('reports an item it could not read rather than shipping it empty', async () => {
    mockGetDocs.mockRejectedValue(new Error('offline'));

    const bundle = await bundleSubShareContent({
      hostUid: 'teacher-1',
      boards: [board('b1', 'Warm up', [drawing('w1', true, ['p1'])])],
    });

    expect(bundle.items).toEqual([]);
    expect(bundle.failures).toEqual([
      { kind: 'drawing', itemId: 'w1', label: 'Drawing on Warm up' },
    ]);
  });

  it('carries on to the next board after a failure', async () => {
    mockGetDocs
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ docs: [] });

    const bundle = await bundleSubShareContent({
      hostUid: 'teacher-1',
      boards: [
        board('b1', 'Warm up', [drawing('w1', true, ['p1'])]),
        board('b2', 'Reading', [drawing('w2', true, ['p1'])]),
      ],
    });

    expect(bundle.failures.map((f) => f.itemId)).toEqual(['w1']);
    expect(bundle.items.map((i) => i.id)).toEqual(['drawing_w2']);
  });

  describe('smart notebook', () => {
    it('bundles the notebook the widget is open on', async () => {
      mockGetDoc.mockResolvedValue(
        notebookDoc('nb-1', {
          title: 'Fractions',
          pageUrls: ['https://storage/page1?token=a'],
          pagePaths: ['users/teacher-1/notebooks/nb-1/page0.svg'],
          createdAt: 7,
          hiddenPages: [2],
        })
      );

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Warm up', [notebookWidget('w1', 'nb-1')])],
      });

      expect(bundle.failures).toEqual([]);
      expect(bundle.items.map((i) => i.id)).toEqual(['notebook_nb-1']);
      expect(bundle.items[0].doc.itemId).toBe('nb-1');
      expect(bundle.items[0].doc.payload).toEqual({
        notebook: {
          id: 'nb-1',
          title: 'Fractions',
          pageUrls: ['https://storage/page1?token=a'],
          pagePaths: ['users/teacher-1/notebooks/nb-1/page0.svg'],
          assetUrls: [],
          createdAt: 7,
          sections: undefined,
          objectLinks: undefined,
          hiddenPages: [2],
        },
      });
      const ref = (doc as Mock).mock.results[0].value as { __path: string };
      expect(ref.__path).toBe('users/teacher-1/notebooks/nb-1');
    });

    it('skips a widget with no notebook chosen', async () => {
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Warm up', [notebookWidget('w1', null)])],
      });

      expect(bundle.items).toEqual([]);
      expect(mockGetDoc).not.toHaveBeenCalled();
    });

    it('bundles a notebook shared by two boards once', async () => {
      mockGetDoc.mockResolvedValue(
        notebookDoc('nb-1', { title: 'Fractions', pageUrls: [] })
      );

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [
          board('b1', 'Warm up', [notebookWidget('w1', 'nb-1')]),
          board('b2', 'Reading', [notebookWidget('w2', 'nb-1')]),
        ],
      });

      expect(bundle.items.map((i) => i.id)).toEqual(['notebook_nb-1']);
      expect(mockGetDoc).toHaveBeenCalledTimes(1);
    });

    it('reports a notebook that no longer exists', async () => {
      mockGetDoc.mockResolvedValue({ id: 'nb-1', exists: () => false });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Warm up', [notebookWidget('w1', 'nb-1')])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures).toEqual([
        { kind: 'notebook', itemId: 'nb-1', label: 'Notebook on Warm up' },
      ]);
    });

    it('reports a notebook it could not read', async () => {
      mockGetDoc.mockRejectedValue(new Error('offline'));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Warm up', [notebookWidget('w1', 'nb-1')])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures.map((f) => f.kind)).toEqual(['notebook']);
    });
  });

  describe('custom widget', () => {
    it('bundles the definition doc the widget points at', async () => {
      mockGetDoc.mockResolvedValue(
        customWidgetDoc('cw-1', {
          title: 'Dice',
          accessLevel: 'beta',
          betaUsers: ['teacher@orono.k12.mn.us'],
          mode: 'block',
        })
      );

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Warm up', [customWidget('w1', 'cw-1')])],
      });

      expect(bundle.failures).toEqual([]);
      expect(bundle.items.map((i) => i.id)).toEqual(['customWidget_cw-1']);
      expect(bundle.items[0].doc.payload).toEqual({
        doc: {
          id: 'cw-1',
          title: 'Dice',
          mode: 'block',
          updatedAt: 0,
          gridDefinition: undefined,
          codeContent: undefined,
        },
      });
      const ref = (doc as Mock).mock.results.at(-1)?.value as {
        __path: string;
      };
      expect(ref.__path).toBe('custom_widgets/cw-1');
    });

    it('leaves the beta-access email list out of the bundle', async () => {
      mockGetDoc.mockResolvedValue(
        customWidgetDoc('cw-1', {
          title: 'Dice',
          mode: 'block',
          accessLevel: 'beta',
          betaUsers: ['someone.else@orono.k12.mn.us'],
          createdBy: 'teacher-1',
          buildings: ['ohs'],
          slug: 'dice',
          settings: [{ key: 'sides' }],
        })
      );

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Warm up', [customWidget('w1', 'cw-1')])],
      });

      const payload = bundle.items[0].doc.payload as { doc: object };
      expect(Object.keys(payload.doc).sort()).toEqual([
        'codeContent',
        'gridDefinition',
        'id',
        'mode',
        'title',
        'updatedAt',
      ]);
      expect(JSON.stringify(payload.doc)).not.toContain('someone.else');
    });

    it('skips a custom widget with no definition chosen', async () => {
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Warm up', [customWidget('w1', null)])],
      });

      expect(bundle.items).toEqual([]);
      expect(mockGetDoc).not.toHaveBeenCalled();
    });

    it('bundles a definition shared by two boards once', async () => {
      mockGetDoc.mockResolvedValue(customWidgetDoc('cw-1', { title: 'Dice' }));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [
          board('b1', 'Warm up', [customWidget('w1', 'cw-1')]),
          board('b2', 'Reading', [customWidget('w2', 'cw-1')]),
        ],
      });

      expect(bundle.items.map((i) => i.id)).toEqual(['customWidget_cw-1']);
      expect(mockGetDoc).toHaveBeenCalledTimes(1);
    });

    it('reports a definition that no longer exists', async () => {
      mockGetDoc.mockResolvedValue({ id: 'cw-1', exists: () => false });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Warm up', [customWidget('w1', 'cw-1')])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures).toEqual([
        {
          kind: 'customWidget',
          itemId: 'cw-1',
          label: 'Custom widget on Warm up',
        },
      ]);
    });

    it('reports a definition it could not read', async () => {
      mockGetDoc.mockRejectedValue(new Error('offline'));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Warm up', [customWidget('w1', 'cw-1')])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures.map((f) => f.kind)).toEqual(['customWidget']);
    });
  });

  describe('project', () => {
    const run = {
      projectId: 'p-1',
      teacherUid: 'teacher-1',
      title: 'Ecosystem poster',
      steps: [{ id: 's1', title: 'Research' }],
      classIds: ['class-a'],
      classNames: { 'class-a': 'Period 1' },
      approvalStepIds: [],
      rubric: { criteria: [] },
      dueAt: 123,
      showStatusToStudents: true,
      acceptingUpdates: true,
      updatedAt: 9,
    };

    const group = {
      id: 'g1',
      name: 'Group 1',
      classId: 'class-a',
      order: 0,
      stepStates: { s1: 'done' },
      color: 'bg-sky-500',
      peerVisible: true,
      memberUids: ['student-uid-1'],
      workLinks: [
        { id: 'l1', url: 'https://docs/x', addedByUid: 'student-uid-1' },
      ],
      driveFolderId: 'folder-1',
      updatedAt: 9,
    };

    it('bundles the run derived from the host uid and its groups', async () => {
      mockGetDoc.mockResolvedValue(runDoc('teacher-1_p-1', run));
      mockGetDocs.mockResolvedValue(groupSnap([group]));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Science', [projectsWidget('w1', 'p-1')])],
      });

      expect(bundle.failures).toEqual([]);
      expect(bundle.items.map((i) => i.id)).toEqual(['project_p-1']);
      expect(bundle.items[0].doc.payload).toEqual({
        run: {
          id: 'teacher-1_p-1',
          projectId: 'p-1',
          title: 'Ecosystem poster',
          steps: [{ id: 's1', title: 'Research' }],
          classNames: { 'class-a': 'Period 1' },
        },
        groups: [
          {
            id: 'g1',
            name: 'Group 1',
            classId: 'class-a',
            order: 0,
            stepStates: { s1: 'done' },
            color: 'bg-sky-500',
          },
        ],
      });
      const runRef = (doc as Mock).mock.results.at(-1)?.value as {
        __path: string;
      };
      expect(runRef.__path).toBe('project_runs/teacher-1_p-1');
      const groupsRef = (collection as Mock).mock.results.at(-1)?.value as {
        __path: string;
      };
      expect(groupsRef.__path).toBe('project_runs/teacher-1_p-1/groups');
    });

    it('leaves student uids, work links and the rubric out of the bundle', async () => {
      mockGetDoc.mockResolvedValue(runDoc('teacher-1_p-1', run));
      mockGetDocs.mockResolvedValue(groupSnap([group]));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Science', [projectsWidget('w1', 'p-1')])],
      });

      const payload = bundle.items[0].doc.payload as {
        run: object;
        groups: object[];
      };
      expect(Object.keys(payload.run).sort()).toEqual([
        'classNames',
        'id',
        'projectId',
        'steps',
        'title',
      ]);
      expect(Object.keys(payload.groups[0]).sort()).toEqual([
        'classId',
        'color',
        'id',
        'name',
        'order',
        'stepStates',
      ]);
      const json = JSON.stringify(payload);
      expect(json).not.toContain('student-uid-1');
      expect(json).not.toContain('https://docs/x');
      expect(json).not.toContain('rubric');
    });

    it('skips a widget with no project open', async () => {
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Science', [projectsWidget('w1', null)])],
      });

      expect(bundle.items).toEqual([]);
      expect(mockGetDoc).not.toHaveBeenCalled();
    });

    it('bundles a project shared by two boards once', async () => {
      mockGetDoc.mockResolvedValue(runDoc('teacher-1_p-1', run));
      mockGetDocs.mockResolvedValue(groupSnap([group]));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [
          board('b1', 'Science', [projectsWidget('w1', 'p-1')]),
          board('b2', 'Period 2', [projectsWidget('w2', 'p-1')]),
        ],
      });

      expect(bundle.items.map((i) => i.id)).toEqual(['project_p-1']);
      expect(mockGetDoc).toHaveBeenCalledTimes(1);
    });

    it('reports a project that was never started', async () => {
      mockGetDoc.mockResolvedValue({
        id: 'teacher-1_p-1',
        exists: () => false,
      });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Science', [projectsWidget('w1', 'p-1')])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures).toEqual([
        { kind: 'project', itemId: 'p-1', label: 'Project on Science' },
      ]);
    });

    it('reports groups it could not read', async () => {
      mockGetDoc.mockResolvedValue(runDoc('teacher-1_p-1', run));
      mockGetDocs.mockRejectedValue(new Error('offline'));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Science', [projectsWidget('w1', 'p-1')])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures.map((f) => f.kind)).toEqual(['project']);
    });
  });

  describe('activity wall', () => {
    const entry = {
      title: 'Exit tickets',
      prompt: 'What stuck with you today?',
      mode: 'text',
      moderationEnabled: true,
      identificationMode: 'name',
      createdAt: 1,
      updatedAt: 2,
      layout: 'wall',
      showNames: true,
      classId: 'class-a',
      classIds: ['class-a', 'class-b'],
      rosterIds: ['roster-7'],
    };

    it('bundles the wall definition the widget has open', async () => {
      mockGetDoc.mockResolvedValue(wallDoc('aw-1', entry));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Exit', [wallWidget('w1', 'aw-1')])],
      });

      expect(bundle.failures).toEqual([]);
      expect(bundle.items.map((i) => i.id)).toEqual(['activityWall_aw-1']);
      const payload = bundle.items[0].doc.payload as {
        entry: { id: string; title: string; prompt: string };
        hostUid: string;
      };
      expect(payload.entry.id).toBe('aw-1');
      expect(payload.entry.title).toBe('Exit tickets');
      expect(payload.entry.prompt).toBe('What stuck with you today?');
      expect(payload.hostUid).toBe('teacher-1');
      const ref = (doc as Mock).mock.results.at(-1)?.value as {
        __path: string;
      };
      expect(ref.__path).toBe('users/teacher-1/activity_wall_activities/aw-1');
    });

    it('leaves the class and roster targeting out of the bundle', async () => {
      mockGetDoc.mockResolvedValue(wallDoc('aw-1', entry));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Exit', [wallWidget('w1', 'aw-1')])],
      });

      const payload = bundle.items[0].doc.payload as { entry: object };
      expect(Object.keys(payload.entry).sort()).toEqual([
        'acceptingResponses',
        'allowCommentResponses',
        'allowComments',
        'allowGuests',
        'allowLikes',
        'allowStudentDelete',
        'allowStudentEdit',
        'allowedTypes',
        'appearance',
        'createdAt',
        'id',
        'identificationMode',
        'layout',
        'mapCenter',
        'maxPostsPerStudent',
        'mode',
        'moderationEnabled',
        'prompt',
        'sections',
        'showNames',
        'studentsCanSeePosts',
        'tableCols',
        'tableRows',
        'title',
        'updatedAt',
      ]);
      const json = JSON.stringify(payload.entry);
      expect(json).not.toContain('class-b');
      expect(json).not.toContain('roster-7');
    });

    it('derives the legacy fields a wall predating the redesign has none of', async () => {
      mockGetDoc.mockResolvedValue(
        wallDoc('aw-1', {
          title: 'Old wall',
          prompt: 'Post a photo',
          mode: 'photo',
          identificationMode: 'name',
        })
      );

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Exit', [wallWidget('w1', 'aw-1')])],
      });

      const payload = bundle.items[0].doc.payload as {
        entry: {
          layout?: string;
          appearance?: unknown;
          allowedTypes?: unknown;
          showNames?: boolean;
        };
      };
      expect(payload.entry.layout).toBeDefined();
      expect(payload.entry.appearance).toBeDefined();
      expect(payload.entry.allowedTypes).toBeDefined();
      expect(payload.entry.showNames).toBe(true);
    });

    it('never reads the wall’s submissions', async () => {
      mockGetDoc.mockResolvedValue(wallDoc('aw-1', entry));
      mockGetDocs.mockResolvedValue({ docs: [] });

      await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Exit', [wallWidget('w1', 'aw-1')])],
      });

      const paths = (collection as Mock).mock.results.map(
        (r) => (r.value as { __path: string }).__path
      );
      expect(
        paths.some((path) => path.includes('activity_wall_sessions'))
      ).toBe(false);
      expect(paths.some((path) => path.includes('submissions'))).toBe(false);
    });

    it('skips a widget with no wall open', async () => {
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Exit', [wallWidget('w1', null)])],
      });

      expect(bundle.items).toEqual([]);
      expect(mockGetDoc).not.toHaveBeenCalled();
    });

    it('bundles a wall shared by two boards once', async () => {
      mockGetDoc.mockResolvedValue(wallDoc('aw-1', entry));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [
          board('b1', 'Exit', [wallWidget('w1', 'aw-1')]),
          board('b2', 'Period 2', [wallWidget('w2', 'aw-1')]),
        ],
      });

      expect(bundle.items.map((i) => i.id)).toEqual(['activityWall_aw-1']);
      expect(mockGetDoc).toHaveBeenCalledTimes(1);
    });

    it('reports a wall that no longer exists', async () => {
      mockGetDoc.mockResolvedValue({ id: 'aw-1', exists: () => false });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Exit', [wallWidget('w1', 'aw-1')])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures).toEqual([
        {
          kind: 'activityWall',
          itemId: 'aw-1',
          label: 'Activity Wall on Exit',
        },
      ]);
    });

    it('reports a wall it could not read', async () => {
      mockGetDoc.mockRejectedValue(new Error('offline'));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Exit', [wallWidget('w1', 'aw-1')])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures.map((f) => f.kind)).toEqual(['activityWall']);
    });
  });
  describe('calendar', () => {
    const events = [
      { title: 'Staff meeting', date: '2026-09-24', time: '3:30 PM' },
      { title: 'Field trip', date: '2026-09-25' },
    ];

    it('bundles every personal calendar the widget is configured with', async () => {
      const readCalendar = vi.fn().mockResolvedValue(events);

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [
          board('b1', 'Homeroom', [
            calendarWidget('w1', ['primary', 'coach@school.org']),
          ]),
        ],
        services: { readCalendar },
        approvedCalendarIds: ['primary', 'coach@school.org'],
      });

      expect(bundle.failures).toEqual([]);
      expect(bundle.items.map((i) => i.id)).toEqual(['calendar_w1']);
      expect(readCalendar).toHaveBeenCalledTimes(2);
      expect((readCalendar.mock.calls as string[][]).map((c) => c[0])).toEqual([
        'primary',
        'coach@school.org',
      ]);
      const payload = bundle.items[0].doc.payload as { events: unknown[] };
      expect(payload.events).toHaveLength(4);
    });

    it('asks for a fortnight from today', async () => {
      const readCalendar = vi.fn().mockResolvedValue([]);

      await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Homeroom', [calendarWidget('w1', ['primary'])])],
        services: { readCalendar },
        approvedCalendarIds: ['primary', 'coach@school.org'],
      });

      const [, timeMin, timeMax] = readCalendar.mock.calls[0] as string[];
      const spanDays = (Date.parse(timeMax) - Date.parse(timeMin)) / 86_400_000;
      expect(spanDays).toBe(14);
    });

    it('keys the bundle on the widget, since events live in its config', async () => {
      const readCalendar = vi.fn().mockResolvedValue(events);

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [
          board('b1', 'Homeroom', [
            calendarWidget('w1', ['primary']),
            calendarWidget('w2', ['primary']),
          ]),
        ],
        services: { readCalendar },
        approvedCalendarIds: ['primary', 'coach@school.org'],
      });

      expect(bundle.items.map((i) => i.id)).toEqual([
        'calendar_w1',
        'calendar_w2',
      ]);
    });

    it('leaves a widget with no personal calendars alone', async () => {
      const readCalendar = vi.fn().mockResolvedValue([]);

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Homeroom', [calendarWidget('w1', [])])],
        services: { readCalendar },
        approvedCalendarIds: ['primary', 'coach@school.org'],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures).toEqual([]);
      expect(readCalendar).not.toHaveBeenCalled();
    });

    it('reports a failure when no reader was supplied', async () => {
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Homeroom', [calendarWidget('w1', ['primary'])])],
        approvedCalendarIds: ['primary'],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures).toEqual([
        { kind: 'calendar', itemId: 'w1', label: 'Calendar on Homeroom' },
      ]);
    });

    it('never reads a calendar id the host did not confirm', async () => {
      const readCalendar = vi.fn().mockResolvedValue(events);

      const none = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Homeroom', [calendarWidget('w1', ['primary'])])],
        services: { readCalendar },
        approvedCalendarIds: [],
      });
      expect(none.items).toEqual([]);
      expect(none.failures).toEqual([]);

      await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [
          board('b1', 'Homeroom', [
            calendarWidget('w1', ['primary', 'host@school.org']),
          ]),
        ],
        services: { readCalendar },
        approvedCalendarIds: ['host@school.org'],
      });
      expect((readCalendar.mock.calls as string[][]).map((c) => c[0])).toEqual([
        'host@school.org',
      ]);
    });

    it('reads every calendar a widget names when the share has no ticked list (safeguards off)', async () => {
      const readCalendar = vi.fn().mockResolvedValue(events);
      await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [
          board('b1', 'Homeroom', [
            calendarWidget('w1', ['primary', 'host@school.org']),
          ]),
        ],
        services: { readCalendar },
      });
      expect((readCalendar.mock.calls as string[][]).map((c) => c[0])).toEqual([
        'primary',
        'host@school.org',
      ]);
    });

    it('reports a failure when the calendar read throws', async () => {
      const readCalendar = vi.fn().mockRejectedValue(new Error('401'));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Homeroom', [calendarWidget('w1', ['primary'])])],
        services: { readCalendar },
        approvedCalendarIds: ['primary', 'coach@school.org'],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures.map((f) => f.kind)).toEqual(['calendar']);
    });
  });
  describe('flashcards', () => {
    const set = {
      title: 'Cell biology',
      description: 'Unit 3 vocabulary',
      termLanguage: 'en',
      definitionLanguage: 'en',
      cards: [{ id: 'c1', term: 'Mitochondria', definition: 'Powerhouse' }],
      folderId: 'folder-1',
      publicShareId: 'public-abc',
      createdAt: 1,
      updatedAt: 2,
    };

    it('bundles the set the widget is presenting', async () => {
      mockGetDoc.mockResolvedValue(setDoc('s-1', set));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Biology', [flashcardsWidget('w1', 's-1')])],
      });

      expect(bundle.failures).toEqual([]);
      expect(bundle.items.map((i) => i.id)).toEqual(['flashcards_s-1']);
      const payload = bundle.items[0].doc.payload as {
        set: { cards: unknown[] };
      };
      expect(payload.set.cards).toHaveLength(1);
    });

    it('leaves the public share link and the folder out', async () => {
      mockGetDoc.mockResolvedValue(setDoc('s-1', set));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Biology', [flashcardsWidget('w1', 's-1')])],
      });

      const payload = bundle.items[0].doc.payload as {
        set: Record<string, unknown>;
      };
      expect(Object.keys(payload.set).sort()).toEqual([
        'cards',
        'definitionLanguage',
        'description',
        'id',
        'termLanguage',
        'title',
      ]);
      const json = JSON.stringify(payload.set);
      expect(json).not.toContain('public-abc');
      expect(json).not.toContain('folder-1');
    });

    it('reads the teacher’s own set, not the sub’s', async () => {
      mockGetDoc.mockResolvedValue(setDoc('s-1', set));

      await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Biology', [flashcardsWidget('w1', 's-1')])],
      });

      expect((doc as Mock).mock.calls.at(-1)?.slice(1)).toEqual([
        'users',
        'teacher-1',
        'flashcard_sets',
        's-1',
      ]);
    });

    it('skips a widget presenting nothing', async () => {
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Biology', [flashcardsWidget('w1', null)])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures).toEqual([]);
    });

    it('reports a set it could not read', async () => {
      mockGetDoc.mockResolvedValue({ exists: () => false });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Biology', [flashcardsWidget('w1', 's-1')])],
      });

      expect(bundle.items).toEqual([]);
      expect(bundle.failures).toEqual([
        { kind: 'flashcards', itemId: 's-1', label: 'Flashcards on Biology' },
      ]);
    });
  });
  describe('quiz', () => {
    const quizWidget = (id: string, quizId: string | null) =>
      ({
        id,
        type: 'quiz' satisfies WidgetType,
        config: { selectedQuizId: quizId },
      }) as unknown as WidgetData;

    const metaDoc = (fields: Record<string, unknown> = {}) => ({
      id: 'q-1',
      exists: () => true,
      data: () => ({ driveFileId: 'file-1', order: 3, ...fields }),
    });

    const quizBoards = [board('b1', 'Period 2', [quizWidget('w1', 'q-1')])];

    it('bundles the open quiz from its Drive file, field by field', async () => {
      mockGetDoc.mockResolvedValue(metaDoc());
      const loadQuiz = vi.fn().mockResolvedValue({
        id: 'q-1',
        title: 'Cells',
        questions: [{ id: 'q1', text: 'Nucleus?', correctAnswer: 'yes' }],
        createdAt: 1,
        updatedAt: 2,
        language: 'es-MX',
        syncLinkage: { groupId: 'g-1', lastSyncedVersion: 4 },
      });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: quizBoards,
        services: { loadQuiz },
      });

      expect(loadQuiz).toHaveBeenCalledWith('file-1');
      expect(bundle.items).toEqual([]);
      expect(bundle.keys).toHaveLength(1);
      expect(bundle.keys[0].id).toBe('quiz_q-1');
      expect(bundle.keys[0].doc.payload).toEqual({
        quiz: {
          id: 'q-1',
          title: 'Cells',
          questions: [{ id: 'q1', text: 'Nucleus?', correctAnswer: 'yes' }],
          createdAt: 1,
          updatedAt: 2,
          language: 'es-MX',
        },
      });
    });

    it('bundles only reviewed, current translations into the key', async () => {
      const questions = [
        {
          id: 'q1',
          type: 'MC',
          text: 'Nucleus?',
          correctAnswer: 'yes',
          incorrectAnswers: ['no'],
          timeLimit: 30,
        },
        {
          id: 'q2',
          type: 'MC',
          text: 'Wall?',
          correctAnswer: 'yes',
          incorrectAnswers: ['no'],
          timeLimit: 30,
        },
        {
          id: 'q3',
          type: 'MC',
          text: 'Edited since?',
          correctAnswer: 'yes',
          incorrectAnswers: ['no'],
          timeLimit: 30,
        },
      ] as unknown as QuizQuestion[];
      const fresh = {
        q1: await hashQuestionForTranslation(questions[0]),
        q2: await hashQuestionForTranslation(questions[1]),
        q3: 'stale-hash',
      };
      mockGetDoc.mockResolvedValue(
        metaDoc({
          translations: {
            es: { driveFileId: 'tr-es' },
            vi: { driveFileId: 'tr-vi' },
          },
        })
      );
      const loadTranslation = vi.fn(
        (fileId: string): Promise<QuizTranslation> =>
          fileId === 'tr-es'
            ? Promise.resolve({
                locale: 'es',
                title: 'Células',
                sourceHashes: fresh,
                reviewedQuestionIds: ['q1', 'q3'],
                questions: {
                  q1: {
                    text: '¿Núcleo?',
                    choices: ['sí', 'no'],
                    rubricSnapshot: { id: 'r' },
                  },
                  q2: { text: '¿Pared?' },
                  q3: { text: '¿Editado?' },
                },
              } as unknown as QuizTranslation)
            : Promise.reject(new Error('sidecar missing'))
      );
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: quizBoards,
        services: {
          loadQuiz: vi
            .fn()
            .mockResolvedValue({ id: 'q-1', title: 'Cells', questions }),
          loadTranslation,
        },
      });

      expect(
        (bundle.keys[0].doc.payload as { quiz: Record<string, unknown> }).quiz
          .translations
      ).toEqual({
        es: {
          title: 'Células',
          questions: { q1: { text: '¿Núcleo?', choices: ['sí', 'no'] } },
        },
      });
    });

    it('bundles the quiz’s sections as placed sections', async () => {
      mockGetDoc.mockResolvedValue(metaDoc());
      const loadQuiz = vi.fn().mockResolvedValue({
        id: 'q-1',
        title: 'Cells',
        questions: [
          { id: 'q1', text: 'A?' },
          { id: 'q2', text: 'B?' },
        ],
        order: [
          { kind: 'section', id: 's1' },
          { kind: 'question', id: 'q1' },
          { kind: 'question', id: 'q2' },
        ],
        sections: [{ id: 's1', title: 'Part A', chooseCount: 1 }],
        createdAt: 1,
        updatedAt: 2,
      });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: quizBoards,
        services: { loadQuiz },
      });

      expect(bundle.keys[0].doc.payload).toMatchObject({
        quiz: {
          sessionSections: [
            {
              id: 's1',
              title: 'Part A',
              chooseCount: 1,
              questionIds: ['q1', 'q2'],
            },
          ],
        },
      });
    });

    describe('with a question bank pull', () => {
      const bankQuiz = {
        id: 'q-1',
        title: 'Cells',
        questions: [{ id: 'q1', text: 'Fixed?' }],
        bankSlots: [
          {
            id: 'slot-1',
            bankId: 'bank-1',
            bankTitle: 'Organelles',
            mode: 'random',
            count: 1,
            points: 2,
          },
        ],
        order: [
          { kind: 'section', id: 's1' },
          { kind: 'question', id: 'q1' },
          { kind: 'slot', id: 'slot-1' },
        ],
        sections: [{ id: 's1', title: 'Part A' }],
        createdAt: 1,
        updatedAt: 2,
      };
      const bank = {
        id: 'bank-1',
        title: 'Organelles',
        questions: [
          { id: 'b1', text: 'Ribosome?', stimulusIds: ['pic'] },
          { id: 'b2', text: 'Vacuole?' },
        ],
        stimuli: [{ id: 'pic', type: 'text', title: 'Cell', text: 'A cell' }],
      };
      const bundleWith = (banks: Map<string, unknown>, quiz = bankQuiz) => {
        mockGetDoc.mockResolvedValue(metaDoc());
        const saveDriveSnapshot = vi.fn().mockResolvedValue('resolved-file-1');
        return {
          saveDriveSnapshot,
          bundle: bundleSubShareContent({
            hostUid: 'teacher-1',
            boards: quizBoards,
            services: {
              loadQuiz: vi.fn().mockResolvedValue(quiz),
              loadBankContentsForQuiz: vi.fn().mockResolvedValue(banks),
              saveDriveSnapshot,
            },
          }),
        };
      };

      it('bundles the fixed questions, the bank pool and how many to draw', async () => {
        const { bundle, saveDriveSnapshot } = bundleWith(
          new Map([['bank-1', bank]])
        );
        const { keys, failures } = await bundle;

        expect(failures).toEqual([]);
        expect(keys[0].doc.payload).toMatchObject({
          quiz: {
            questions: [
              { id: 'q1' },
              { id: 'b1', points: 2 },
              { id: 'b2', points: 2 },
            ],
            stimuli: [{ id: 'pic' }],
            sessionSections: [{ id: 's1', questionIds: ['q1', 'b1', 'b2'] }],
            sessionBankSlots: [
              {
                id: 'slot-1',
                count: 1,
                points: 2,
                poolQuestionIds: ['b1', 'b2'],
                position: 1,
              },
            ],
            resolvedDriveFileId: 'resolved-file-1',
          },
        });
        expect(saveDriveSnapshot).toHaveBeenCalledTimes(1);
      });

      it('bundles a quiz made only of bank pulls', async () => {
        const { bundle } = bundleWith(new Map([['bank-1', bank]]), {
          ...bankQuiz,
          questions: [],
        });

        expect((await bundle).keys[0].doc.payload).toMatchObject({
          quiz: { questions: [{ id: 'b1' }, { id: 'b2' }] },
        });
      });

      it('reports the quiz when a bank cannot be read', async () => {
        const { bundle, saveDriveSnapshot } = bundleWith(new Map());
        const { keys, failures } = await bundle;

        expect(keys).toEqual([]);
        expect(failures).toEqual([
          { kind: 'quiz', itemId: 'q-1', label: 'Quiz on Period 2' },
        ]);
        expect(saveDriveSnapshot).not.toHaveBeenCalled();
      });

      it('reports a quiz whose bank pool is too large for one document', async () => {
        const { bundle } = bundleWith(
          new Map([
            [
              'bank-1',
              {
                ...bank,
                questions: [{ id: 'b1', text: 'x'.repeat(1_000_000) }],
              },
            ],
          ])
        );
        const { keys, failures } = await bundle;

        expect(keys).toEqual([]);
        expect(failures).toHaveLength(1);
      });
    });

    it('reports a quiz with no Drive file', async () => {
      mockGetDoc.mockResolvedValue(metaDoc({ driveFileId: '' }));

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: quizBoards,
        services: { loadQuiz: vi.fn() },
      });

      expect(bundle.keys).toEqual([]);
      expect(bundle.failures).toHaveLength(1);
    });

    it('reports a quiz when there is no Drive reader', async () => {
      mockGetDoc.mockResolvedValue(metaDoc());

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: quizBoards,
      });

      expect(bundle.keys).toEqual([]);
      expect(bundle.failures).toHaveLength(1);
    });

    it('needs Drive when a quiz is open', () => {
      expect(subShareNeedsDrive(quizBoards)).toBe(true);
    });

    it('reads nothing for a widget with no quiz open', async () => {
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [quizWidget('w1', null)])],
      });

      expect(mockGetDoc).not.toHaveBeenCalled();
      expect(bundle.keys).toEqual([]);
    });

    it('reads the quiz from the teacher’s own account', async () => {
      mockGetDoc.mockResolvedValue({
        id: 'q-1',
        exists: () => true,
        data: () => ({ driveFileId: 'file-1' }),
      });

      await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [quizWidget('w1', 'q-1')])],
        services: { loadQuiz: vi.fn().mockResolvedValue({ questions: [] }) },
      });

      expect((doc as Mock).mock.results.at(-1)?.value).toEqual({
        __path: 'users/teacher-1/quizzes/q-1',
      });
    });

    it('reports a quiz it could not read', async () => {
      mockGetDoc.mockResolvedValue({ exists: () => false });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [quizWidget('w1', 'q-1')])],
      });

      expect(bundle.keys).toEqual([]);
      expect(bundle.failures).toEqual([
        { kind: 'quiz', itemId: 'q-1', label: 'Quiz on Period 2' },
      ]);
    });
  });

  describe('video activity', () => {
    const vaWidget = (id: string, activityId: string | null) =>
      ({
        id,
        type: 'video-activity' satisfies WidgetType,
        config: { selectedActivityId: activityId },
      }) as unknown as WidgetData;

    const metaDoc = (fields: Record<string, unknown>) => ({
      id: 'va-1',
      exists: () => true,
      data: () => fields,
    });

    it('bundles the open activity as a key, field by field', async () => {
      mockGetDoc.mockResolvedValue(
        metaDoc({
          id: 'va-1',
          title: 'Mitosis',
          youtubeUrl: 'https://youtu.be/abc',
          driveFileId: 'file-1',
          questionCount: 1,
          createdAt: 1,
          updatedAt: 2,
          folderId: 'folder-9',
          sync: { groupId: 'g-1', lastSyncedVersion: 4 },
        })
      );
      const loadVideoActivity = vi.fn().mockResolvedValue({
        id: 'va-1',
        title: 'Mitosis',
        youtubeUrl: 'https://youtu.be/abc',
        videoDuration: 610,
        questions: [
          { id: 'q1', text: 'Which phase?', type: 'MC', timestamp: 30 },
        ],
        createdAt: 1,
        updatedAt: 2,
      });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [vaWidget('w1', 'va-1')])],
        services: { loadVideoActivity },
      });

      expect(loadVideoActivity).toHaveBeenCalledWith('file-1');
      expect(bundle.items).toEqual([]);
      expect(bundle.keys).toHaveLength(1);
      expect(bundle.keys[0].id).toBe('videoActivity_va-1');
      expect(bundle.keys[0].doc.payload).toEqual({
        activity: {
          id: 'va-1',
          title: 'Mitosis',
          youtubeUrl: 'https://youtu.be/abc',
          videoDuration: 610,
          questions: [
            { id: 'q1', text: 'Which phase?', type: 'MC', timestamp: 30 },
          ],
          createdAt: 1,
          updatedAt: 2,
        },
      });
    });

    it('reads the metadata from the teacher’s own account', async () => {
      mockGetDoc.mockResolvedValue(
        metaDoc({ title: 'Mitosis', driveFileId: 'file-1' })
      );

      await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [vaWidget('w1', 'va-1')])],
        services: {
          loadVideoActivity: vi.fn().mockResolvedValue({ questions: [] }),
        },
      });

      expect((doc as Mock).mock.results.at(-1)?.value).toEqual({
        __path: 'users/teacher-1/video_activities/va-1',
      });
    });

    it('reads nothing for a widget with no activity open', async () => {
      const loadVideoActivity = vi.fn();
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [vaWidget('w1', null)])],
        services: { loadVideoActivity },
      });

      expect(mockGetDoc).not.toHaveBeenCalled();
      expect(loadVideoActivity).not.toHaveBeenCalled();
      expect(bundle.keys).toEqual([]);
    });

    it('reports the activity when no Drive reader was passed', async () => {
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [vaWidget('w1', 'va-1')])],
      });

      expect(bundle.keys).toEqual([]);
      expect(bundle.failures).toEqual([
        {
          kind: 'videoActivity',
          itemId: 'va-1',
          label: 'Video activity on Period 2',
        },
      ]);
    });

    it('reports an activity whose Drive file could not be read', async () => {
      mockGetDoc.mockResolvedValue(
        metaDoc({ title: 'Mitosis', driveFileId: 'file-1' })
      );

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [vaWidget('w1', 'va-1')])],
        services: {
          loadVideoActivity: vi.fn().mockRejectedValue(new Error('403')),
        },
      });

      expect(bundle.keys).toEqual([]);
      expect(bundle.failures).toEqual([
        {
          kind: 'videoActivity',
          itemId: 'va-1',
          label: 'Video activity on Period 2',
        },
      ]);
    });

    it('reports an activity whose metadata names no Drive file', async () => {
      mockGetDoc.mockResolvedValue(metaDoc({ title: 'Mitosis' }));
      const loadVideoActivity = vi.fn();

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [vaWidget('w1', 'va-1')])],
        services: { loadVideoActivity },
      });

      expect(loadVideoActivity).not.toHaveBeenCalled();
      expect(bundle.failures).toHaveLength(1);
    });
  });

  describe('guided learning', () => {
    const glWidget = (id: string, setId: string | null) =>
      ({
        id,
        type: 'guided-learning' satisfies WidgetType,
        config: { view: 'player', playerSetId: setId },
      }) as unknown as WidgetData;

    const personalMeta = (fields: Record<string, unknown>) => ({
      id: 'set-1',
      exists: () => true,
      data: () => fields,
    });

    const fullSet = (extra: Record<string, unknown> = {}) => ({
      id: 'set-1',
      schemaVersion: 3,
      title: 'Plant cell',
      imageUrls: ['https://storage/one?token=abc'],
      mode: 'guided',
      createdAt: 1,
      updatedAt: 2,
      steps: [
        {
          id: 's1',
          xPct: 10,
          yPct: 20,
          imageIndex: 0,
          interactionType: 'question',
          question: {
            type: 'multiple-choice',
            text: 'Which part?',
            choices: ['Nucleus', 'Wall'],
            correctAnswer: 'Nucleus',
          },
          audioUrl: 'https://storage/audio?token=abc',
          audioStoragePath: 'users/teacher-1/hotspot_images/audio.mp3',
          videoStoragePath: 'users/teacher-1/hotspot_images/clip.mp4',
          narration: {
            source: 'generated',
            url: 'https://storage/narration?token=abc',
            storagePath: 'users/teacher-1/hotspot_images/narration.mp3',
            durationMs: 4200,
            voice: 'en-US-1',
            textHash: 'abc123',
          },
          tour: { anchorId: 'a1' },
        },
      ],
      ...extra,
    });

    it('bundles the open set as a key, answers and all', async () => {
      mockGetDoc.mockResolvedValue(
        personalMeta({ title: 'Plant cell', driveFileId: 'file-1' })
      );
      const loadGuidedLearningSet = vi.fn().mockResolvedValue(fullSet());

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [glWidget('w1', 'set-1')])],
        services: { loadGuidedLearningSet },
      });

      expect(loadGuidedLearningSet).toHaveBeenCalledWith('file-1');
      expect(bundle.items).toEqual([]);
      expect(bundle.keys).toHaveLength(1);
      expect(bundle.keys[0].id).toBe('guidedLearning_set-1');
      const payload = bundle.keys[0].doc.payload as {
        set: { steps: { question?: { correctAnswer?: string } }[] };
      };
      expect(payload.set.steps[0].question?.correctAnswer).toBe('Nucleus');
    });

    it('leaves the teacher-only parts behind', async () => {
      mockGetDoc.mockResolvedValue(
        personalMeta({ title: 'Plant cell', driveFileId: 'file-1' })
      );
      const loadGuidedLearningSet = vi.fn().mockResolvedValue(
        fullSet({
          authorUid: 'teacher-1',
          imagePaths: ['gl/teacher-1/one'],
          tourSetup: { widgets: ['timer'] },
        })
      );

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [glWidget('w1', 'set-1')])],
        services: { loadGuidedLearningSet },
      });

      const set = (
        bundle.keys[0].doc.payload as {
          set: Record<string, unknown> & {
            steps: Record<string, unknown>[];
          };
        }
      ).set;
      expect('authorUid' in set).toBe(false);
      expect('imagePaths' in set).toBe(false);
      expect('tourSetup' in set).toBe(false);
      expect('tour' in set.steps[0]).toBe(false);
      expect('audioStoragePath' in set.steps[0]).toBe(false);
      expect('videoStoragePath' in set.steps[0]).toBe(false);
      expect(set.steps[0].narration).toEqual({
        url: 'https://storage/narration?token=abc',
        voice: 'en-US-1',
        durationMs: 4200,
      });
      expect(set.imageUrls).toEqual(['https://storage/one?token=abc']);
      expect(set.steps[0].audioUrl).toBe('https://storage/audio?token=abc');
    });

    it('bundles a building set without Drive and marks it', async () => {
      mockGetDoc
        .mockResolvedValueOnce({ exists: () => false })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () =>
            fullSet({
              authorUid: 'admin-1',
              authorName: 'Ms Admin',
              updatedByUid: 'admin-2',
              updatedByName: 'Mr Editor',
              imagePaths: ['p/one.png'],
            }),
        });
      const loadGuidedLearningSet = vi.fn();

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [glWidget('w1', 'set-1')])],
        services: { loadGuidedLearningSet },
      });

      expect(loadGuidedLearningSet).not.toHaveBeenCalled();
      expect(bundle.failures).toEqual([]);
      expect(bundle.keys).toHaveLength(1);
      const payload = bundle.keys[0].doc.payload as {
        set: Record<string, unknown>;
        building?: boolean;
      };
      expect(payload.building).toBe(true);
      expect(payload.set.title).toBe('Plant cell');
      for (const key of [
        'authorUid',
        'authorName',
        'updatedByUid',
        'updatedByName',
      ])
        expect(payload.set).not.toHaveProperty(key);
      expect(payload.set).not.toHaveProperty('imagePaths');
    });

    it('reports a personal set when there is no Drive reader', async () => {
      mockGetDoc.mockResolvedValue(
        personalMeta({ title: 'Plant cell', driveFileId: 'file-1' })
      );

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [glWidget('w1', 'set-1')])],
        services: {},
      });

      expect(bundle.failures).toEqual([
        {
          kind: 'guidedLearning',
          itemId: 'set-1',
          label: 'Guided activity on Period 2',
        },
      ]);
    });

    it('migrates a legacy set the way the teacher’s own load does', async () => {
      mockGetDoc.mockResolvedValue(
        personalMeta({ title: 'Plant cell', driveFileId: 'file-1' })
      );
      const loadGuidedLearningSet = vi.fn().mockResolvedValue({
        id: 'set-1',
        title: 'Plant cell',
        imageUrl: 'https://storage/legacy?token=abc',
        mode: 'guided',
        createdAt: 1,
        updatedAt: 2,
        steps: [
          {
            id: 's1',
            xPct: 10,
            yPct: 20,
            imageIndex: 4,
            interactionType: 'text-popover',
          },
        ],
      });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [glWidget('w1', 'set-1')])],
        services: { loadGuidedLearningSet },
      });

      const set = (
        bundle.keys[0].doc.payload as {
          set: {
            imageUrls: string[];
            steps: { imageIndex: number; showOverlay?: string }[];
          };
        }
      ).set;
      expect(set.imageUrls).toEqual(['https://storage/legacy?token=abc']);
      expect(set.steps[0].imageIndex).toBe(0);
      expect(set.steps[0].showOverlay).toBe('none');
    });

    it('reports a set that is neither the teacher’s nor a building set', async () => {
      mockGetDoc.mockResolvedValue({ exists: () => false });

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [glWidget('w1', 'set-1')])],
        services: { loadGuidedLearningSet: vi.fn() },
      });

      expect(bundle.failures).toEqual([
        {
          kind: 'guidedLearning',
          itemId: 'set-1',
          label: 'Guided activity on Period 2',
        },
      ]);
    });

    it('reads nothing for a widget with no set open', async () => {
      const loadGuidedLearningSet = vi.fn();
      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [glWidget('w1', null)])],
        services: { loadGuidedLearningSet },
      });

      expect(mockGetDoc).not.toHaveBeenCalled();
      expect(loadGuidedLearningSet).not.toHaveBeenCalled();
      expect(bundle.keys).toEqual([]);
    });

    it('reports a set whose Drive file could not be read', async () => {
      mockGetDoc.mockResolvedValue(
        personalMeta({ title: 'Plant cell', driveFileId: 'file-1' })
      );

      const bundle = await bundleSubShareContent({
        hostUid: 'teacher-1',
        boards: [board('b1', 'Period 2', [glWidget('w1', 'set-1')])],
        services: {
          loadGuidedLearningSet: vi.fn().mockRejectedValue(new Error('403')),
        },
      });

      expect(bundle.keys).toEqual([]);
      expect(bundle.failures).toHaveLength(1);
    });
  });
});

describe('guidedLearningShareView', () => {
  it('drops web tour admin notes and editor fields', async () => {
    const { guidedLearningShareView } =
      await import('@/utils/bundleSubShareContent');
    const view = guidedLearningShareView('set-1', {
      title: 'Tour',
      steps: [],
      authorUid: 'u1',
      updatedByAt: 5,
      webGoal: 'goal',
      webSuggestions: {},
      webFixDismissed: {},
      webRevisionPictures: [],
    } as unknown as Parameters<typeof guidedLearningShareView>[1]);
    for (const key of [
      'authorUid',
      'updatedByAt',
      'webGoal',
      'webSuggestions',
      'webFixDismissed',
      'webRevisionPictures',
    ]) {
      expect(view).not.toHaveProperty(key);
    }
    expect(view).toMatchObject({ id: 'set-1', title: 'Tour', steps: [] });
  });
});

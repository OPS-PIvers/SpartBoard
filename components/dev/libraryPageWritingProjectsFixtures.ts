// DEV-only: Writing and Projects fixtures for /library-page-dev.
import { useMemo, useState } from 'react';
import type {
  LibraryFolder,
  ProjectDefinition,
  ProjectRun,
  WritingAssignmentDefinition,
} from '@/types';
import type { UseFoldersResult } from '@/hooks/useFolders';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import type { WritingLibrarySources } from '@/components/widgets/Writing/components/WritingManager';
import type { ProjectsLibrarySources } from '@/components/widgets/Projects/components/ProjectsManager';

const DAY = 86_400_000;
const NOW = Date.now();

const folder = (id: string, name: string, order: number): LibraryFolder => ({
  id,
  name,
  parentId: null,
  order,
  createdAt: NOW - 90 * DAY,
});

const writing = (
  id: string,
  title: string,
  days: number,
  grading: WritingAssignmentDefinition['grading'],
  folderId: string | null = null
): WritingAssignmentDefinition => ({
  id,
  title,
  prompt: `${title}: write a response with evidence from the text.`,
  stimuli: [],
  grading,
  folderId,
  minWords: 250,
  createdAt: NOW - (days + 20) * DAY,
  updatedAt: NOW - days * DAY,
});

export const WRITING_FOLDERS = [
  folder('wf1', 'Unit 3: Argument', 0),
  folder('wf2', 'Narrative writing', 1),
];

export const WRITING_ITEMS: WritingAssignmentDefinition[] = [
  writing('w1', 'Memoir Draft', 1, { mode: 'points', points: 20 }),
  writing('w2', 'Should school start later? Argument essay', 3, {
    mode: 'points',
    points: 50,
  }),
  writing('w3', 'Quick write: a time you changed your mind', 6, {
    mode: 'ungraded',
  }),
  writing(
    'w4',
    'Counterclaim paragraph practice (Period 4 and 6 version with sentence frames)',
    12,
    { mode: 'points', points: 10 }
  ),
  writing('w5', 'Claim and evidence', 8, { mode: 'ungraded' }, 'wf1'),
  writing('w6', 'Personal narrative final', 30, { mode: 'ungraded' }, 'wf2'),
];

const step = (id: string, title: string, days?: number) => ({
  id,
  title,
  ...(days !== undefined ? { dueAt: NOW + days * DAY } : {}),
});

const project = (
  id: string,
  title: string,
  steps: ReturnType<typeof step>[],
  days: number,
  folderId: string | null = null
): ProjectDefinition => ({
  id,
  title,
  steps,
  folderId,
  createdAt: NOW - (days + 30) * DAY,
  updatedAt: NOW - days * DAY,
});

export const PROJECT_FOLDERS = [folder('pf1', 'Science fair', 0)];

export const PROJECT_ITEMS: ProjectDefinition[] = [
  project(
    'p1',
    'Egg Drop Challenge',
    [
      step('p1s1', 'Sketch three designs', 2),
      step('p1s2', 'Pick a design and list materials', 4),
      step('p1s3', 'Build and test', 7),
      step('p1s4', 'Write the reflection', 9),
    ],
    0
  ),
  project(
    'p2',
    'Ecosystem in a Bottle',
    [step('p2s1', 'Research'), step('p2s2', 'Build'), step('p2s3', 'Observe')],
    4
  ),
  project(
    'p3',
    'History Day documentary: The Treaty of Traverse des Sioux and its long shadow',
    [step('p3s1', 'Topic'), step('p3s2', 'Sources')],
    14
  ),
  project('p4', 'New project', [], 20),
  project(
    'p5',
    'Hypothesis and procedure',
    [step('p5s1', 'Question'), step('p5s2', 'Procedure')],
    9,
    'pf1'
  ),
];

export const PROJECT_RUNS: ProjectRun[] = [
  {
    id: 'run1',
    projectId: 'p1',
    teacherUid: 'mock-user-id',
    title: 'Egg Drop Challenge',
    steps: PROJECT_ITEMS[0].steps,
    classIds: [],
    approvalStepIds: [],
    acceptingUpdates: true,
    updatedAt: NOW - DAY,
  },
];

const asyncNoop = (): Promise<void> => Promise.resolve();

const useFixtureFolders = (initial: LibraryFolder[]): UseFoldersResult => {
  const [folders, setFolders] = useState(initial);
  return useMemo(
    () => ({
      folders,
      loading: false,
      error: null,
      createFolder: (name, parentId) => {
        const id = `f-${Date.now()}`;
        setFolders((list) => [
          ...list,
          { ...folder(id, name, list.length), parentId },
        ]);
        return Promise.resolve(id);
      },
      renameFolder: (id, name) => {
        setFolders((list) =>
          list.map((f) => (f.id === id ? { ...f, name } : f))
        );
        return Promise.resolve();
      },
      setFolderColor: asyncNoop,
      setFolderPlcSync: asyncNoop,
      moveFolder: asyncNoop,
      deleteFolder: (id) => {
        setFolders((list) => list.filter((f) => f.id !== id));
        return Promise.resolve(undefined);
      },
      reorderSiblings: asyncNoop,
      moveItem: asyncNoop,
    }),
    [folders]
  );
};

/** Items kept in state, so edits, duplicates and deletes show on the dev page. */
const useFixtureItems = <T extends { id: string; title: string }>(
  initial: T[]
) => {
  const [items, setItems] = useState(initial);
  const save = (item: T) => {
    setItems((list) =>
      list.some((x) => x.id === item.id)
        ? list.map((x) => (x.id === item.id ? item : x))
        : [item, ...list]
    );
    return Promise.resolve();
  };
  const remove = (id: string) => {
    setItems((list) => list.filter((x) => x.id !== id));
    return Promise.resolve();
  };
  const duplicate = (item: T) => {
    const copy = {
      ...item,
      id: `${item.id}-${Date.now()}`,
      title: suggestDuplicateTitle(item.title),
    };
    setItems((list) => [copy, ...list]);
    return Promise.resolve(copy);
  };
  return { items, save, remove, duplicate, setItems };
};

export const useWritingFixtures = (empty: boolean): WritingLibrarySources => {
  const lib = useFixtureItems(empty ? [] : WRITING_ITEMS);
  const folders = useFixtureFolders(empty ? [] : WRITING_FOLDERS);
  return {
    library: {
      assignments: lib.items,
      loading: false,
      error: null,
      saveAssignment: lib.save,
      deleteAssignment: lib.remove,
      duplicateAssignment: lib.duplicate,
      reorderAssignments: asyncNoop,
    },
    folders,
  };
};

export const useProjectsFixtures = (empty: boolean): ProjectsLibrarySources => {
  const lib = useFixtureItems(empty ? [] : PROJECT_ITEMS);
  const folders = useFixtureFolders(empty ? [] : PROJECT_FOLDERS);
  return {
    library: {
      projects: lib.items,
      loading: false,
      error: null,
      saveProject: lib.save,
      deleteProject: lib.remove,
      setArchived: (id, archived) => {
        lib.setItems((list) =>
          list.map((p) =>
            p.id === id ? { ...p, archivedAt: archived ? Date.now() : null } : p
          )
        );
        return Promise.resolve();
      },
      duplicateProject: lib.duplicate,
      reorderProjects: asyncNoop,
    },
    runs: { runs: empty ? [] : PROJECT_RUNS, loading: false, error: null },
    folders,
  };
};

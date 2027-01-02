// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryFolder } from '@/types';

const addDoc = vi.fn();
const updateDoc = vi.fn();
const getDoc = vi.fn();
vi.mock('firebase/firestore', () => ({
  addDoc: (...a: unknown[]): unknown => addDoc(...a) as unknown,
  updateDoc: (...a: unknown[]): unknown => updateDoc(...a) as unknown,
  getDoc: (...a: unknown[]): unknown => getDoc(...a) as unknown,
  collection: (_db: unknown, ...path: string[]) => path.join('/'),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));

import {
  folderSubtree,
  importFolderLink,
  itemFolderLink,
  parentsFirst,
  publishFolderLink,
  readFolderLink,
  shareIdFromUrl,
  type FolderLinkAdapter,
  type SharedFolder,
} from './folderLink';

const folder = (id: string, parentId: string | null): LibraryFolder => ({
  id,
  name: `F ${id}`,
  parentId,
  order: 0,
  createdAt: 0,
});
const folders = [folder('a', null), folder('a1', 'a'), folder('b', null)];

beforeEach(() => {
  addDoc.mockReset();
  updateDoc.mockReset();
  getDoc.mockReset();
});

describe('folderSubtree', () => {
  it('keeps the folder and its subfolders, root first with no parent', () => {
    expect(folderSubtree(folders[1], folders)).toEqual([
      { id: 'a1', name: 'F a1', parentId: null },
    ]);
    expect(folderSubtree(folders[0], folders).map((f) => f.id)).toEqual([
      'a',
      'a1',
    ]);
  });
});

describe('parentsFirst', () => {
  it('orders parents before children and hangs orphans off the root', () => {
    const out = parentsFirst([
      { id: 'r', name: 'R', parentId: null },
      { id: 'c', name: 'C', parentId: 'b' },
      { id: 'b', name: 'B', parentId: 'r' },
      { id: 'o', name: 'O', parentId: 'gone' },
    ]);
    expect(out.map((n) => `${n.id}<${n.parentId}`)).toEqual([
      'r<null',
      'b<r',
      'c<b',
      'o<r',
    ]);
  });
});

describe('shareIdFromUrl', () => {
  it('reads the id from an item share URL', () => {
    expect(shareIdFromUrl('https://x.test/share/quiz/abc')).toBe('abc');
    expect(() => shareIdFromUrl('https://x.test/board/1')).toThrow();
  });
});

describe('itemFolderLink', () => {
  it('shares an item through its own copy link', async () => {
    const link = itemFolderLink(
      'flashcards',
      [{ id: 'f1', title: 'Cells' }],
      (item) => Promise.resolve(`https://x.test/share/flashcards/${item.id}-s`)
    );
    expect(link.items).toEqual([{ id: 'f1', title: 'Cells', folderId: null }]);
    expect(await link.shareOne('f1', new Set())).toBe('f1-s');
    await expect(link.shareOne('gone', new Set())).rejects.toThrow();
  });
});

describe('publishFolderLink', () => {
  const adapter = (
    shareOne: FolderLinkAdapter['shareOne']
  ): FolderLinkAdapter => ({
    library: 'quiz',
    items: [
      { id: 'q1', title: 'One', folderId: 'a' },
      { id: 'q2', title: 'Two', folderId: 'a1' },
      { id: 'q3', title: 'Three', folderId: 'b' },
    ],
    shareOne,
  });

  it('shares each item in the tree and writes one folder link', async () => {
    addDoc.mockResolvedValue({ id: 'link1' });
    const result = await publishFolderLink(
      'me',
      adapter((id) => Promise.resolve(`share-${id}`)),
      folders[0],
      folders
    );
    expect(result.url).toMatch(/\/share\/folder\/link1$/);
    expect(result.failed).toEqual([]);
    const written = addDoc.mock.calls[0][1] as SharedFolder;
    expect(written).toMatchObject({
      library: 'quiz',
      title: 'F a',
      originalAuthor: 'me',
      items: [
        { shareId: 'share-q1', folderId: 'a', title: 'One' },
        { shareId: 'share-q2', folderId: 'a1', title: 'Two' },
      ],
    });
  });

  it('leaves out items whose share fails and names them', async () => {
    addDoc.mockResolvedValue({ id: 'link1' });
    const result = await publishFolderLink(
      'me',
      adapter((id) =>
        id === 'q2' ? Promise.reject(new Error('x')) : Promise.resolve('s')
      ),
      folders[0],
      folders
    );
    expect(result.failed).toEqual(['Two']);
    expect((addDoc.mock.calls[0][1] as SharedFolder).items).toHaveLength(1);
  });

  it('refuses an empty folder', async () => {
    await expect(
      publishFolderLink(
        'me',
        { library: 'quiz', items: [], shareOne: vi.fn() },
        folders[0],
        folders
      )
    ).rejects.toThrow('This folder is empty.');
    expect(addDoc).not.toHaveBeenCalled();
  });
});

describe('publishFolderLink question banks', () => {
  it('names the banks no shared item carries', async () => {
    addDoc.mockResolvedValue({ id: 'link1' });
    const result = await publishFolderLink(
      'me',
      {
        library: 'quiz',
        items: [{ id: 'q1', title: 'One', folderId: 'a' }],
        banks: [
          { id: 'drawn', title: 'Drawn bank', folderId: 'a' },
          { id: 'loose', title: 'Loose bank', folderId: 'a1' },
          { id: 'other', title: 'Other bank', folderId: 'b' },
        ],
        shareOne: (_id, carried) => {
          carried.add('drawn');
          return Promise.resolve('s');
        },
      },
      folders[0],
      folders
    );
    expect(result.skipped).toEqual(['Loose bank']);
  });

  const withBanks = (
    shareBank: FolderLinkAdapter['shareBank'],
    items: FolderLinkAdapter['items'] = [
      { id: 'q1', title: 'One', folderId: 'a' },
    ]
  ): FolderLinkAdapter => ({
    library: 'quiz',
    items,
    banks: [
      { id: 'drawn', title: 'Drawn bank', folderId: 'a' },
      { id: 'loose', title: 'Loose bank', folderId: 'a1' },
      { id: 'other', title: 'Other bank', folderId: 'b' },
    ],
    shareBank,
    shareOne: (_id, carried) => {
      carried.add('drawn');
      return Promise.resolve('s');
    },
  });

  it('carries the banks in the folder beside the quizzes', async () => {
    addDoc.mockResolvedValue({ id: 'link1' });
    const result = await publishFolderLink(
      'me',
      withBanks((id) => Promise.resolve(`bank-${id}`)),
      folders[0],
      folders
    );
    expect(result).toMatchObject({ shared: 3, failed: [], skipped: [] });
    expect((addDoc.mock.calls[0][1] as SharedFolder).items).toEqual([
      { shareId: 's', folderId: 'a', title: 'One' },
      { bankShareId: 'bank-drawn', folderId: 'a', title: 'Drawn bank' },
      { bankShareId: 'bank-loose', folderId: 'a1', title: 'Loose bank' },
    ]);
  });

  it('names a bank that could not be shared unless a quiz carries it', async () => {
    addDoc.mockResolvedValue({ id: 'link1' });
    const result = await publishFolderLink(
      'me',
      withBanks(() => Promise.reject(new Error('x'))),
      folders[0],
      folders
    );
    expect(result.failed).toEqual(['Loose bank']);
  });

  it('shares a folder that holds only banks', async () => {
    addDoc.mockResolvedValue({ id: 'link1' });
    const result = await publishFolderLink(
      'me',
      withBanks((id) => Promise.resolve(id), []),
      folders[1],
      folders
    );
    expect(result.shared).toBe(1);
  });
});

describe('readFolderLink', () => {
  it('refuses a missing or malformed link', async () => {
    getDoc.mockResolvedValueOnce({ exists: () => false });
    await expect(readFolderLink('x')).rejects.toThrow('not found');
    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ library: 'rubric', title: 'T', folders: [], items: [] }),
    });
    await expect(readFolderLink('x')).rejects.toThrow('incomplete');
  });

  it('keeps quizzes and banks and drops malformed items', async () => {
    const items = [
      { shareId: 's1', folderId: 'a', title: 'One' },
      { bankShareId: 'b1', folderId: 'a', title: 'Bank' },
    ];
    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        library: 'quiz',
        title: 'T',
        folders: [],
        items: [
          ...items,
          { bankShareId: 3, folderId: 'a' },
          { folderId: 'a' },
          null,
        ],
      }),
    });
    expect((await readFolderLink('x')).items).toEqual(items);
  });
});

describe('importFolderLink', () => {
  it('creates the folders, imports each item and files it', async () => {
    let n = 0;
    addDoc.mockImplementation(() => Promise.resolve({ id: `new${++n}` }));
    const shared: SharedFolder = {
      library: 'miniApp',
      title: 'Unit',
      folders: [
        { id: 'a', name: 'Unit', parentId: null },
        { id: 'a1', name: 'Week 1', parentId: 'a' },
      ],
      items: [
        { shareId: 's1', folderId: 'a1', title: 'One' },
        { shareId: 's2', folderId: 'a', title: 'Two' },
      ],
      originalAuthor: 'them',
      sharedAt: 1,
    };
    const importOne = vi.fn((id: string) =>
      id === 's2' ? Promise.reject(new Error('x')) : Promise.resolve('app1')
    );
    const result = await importFolderLink('me', shared, importOne, vi.fn());
    expect(addDoc.mock.calls.map((c) => c[0] as string)).toEqual([
      'users/me/miniapp_folders',
      'users/me/miniapp_folders',
    ]);
    expect(addDoc.mock.calls[1][1]).toMatchObject({
      name: 'Week 1',
      parentId: 'new1',
    });
    expect(updateDoc).toHaveBeenCalledWith('users/me/miniapps/app1', {
      folderId: 'new2',
    });
    expect(result).toEqual({ added: 1, failed: ['Two'] });
  });

  it('counts an imported item as added when filing it fails', async () => {
    addDoc.mockResolvedValue({ id: 'new' });
    updateDoc.mockRejectedValue(new Error('offline'));
    const result = await importFolderLink(
      'me',
      {
        library: 'quiz',
        title: 'Unit',
        folders: [{ id: 'a', name: 'Unit', parentId: null }],
        items: [{ shareId: 's1', folderId: 'a', title: 'One' }],
        originalAuthor: 'them',
        sharedAt: 1,
      },
      () => Promise.resolve('quiz1'),
      vi.fn()
    );
    expect(result).toEqual({ added: 1, failed: [] });
  });

  it('imports banks before quizzes and files them in the matching folder', async () => {
    let n = 0;
    addDoc.mockImplementation(() => Promise.resolve({ id: `new${++n}` }));
    const order: string[] = [];
    const importer = (id: string) => {
      order.push(id);
      return Promise.resolve(`${id}-copy`);
    };
    const result = await importFolderLink(
      'me',
      {
        library: 'quiz',
        title: 'Unit',
        folders: [
          { id: 'a', name: 'Unit', parentId: null },
          { id: 'a1', name: 'Week 1', parentId: 'a' },
        ],
        items: [
          { shareId: 'quiz', folderId: 'a', title: 'One' },
          { bankShareId: 'bank', folderId: 'a1', title: 'Bank' },
        ],
        originalAuthor: 'them',
        sharedAt: 1,
      },
      importer,
      importer
    );
    expect(order).toEqual(['bank', 'quiz']);
    expect(updateDoc.mock.calls).toEqual([
      ['users/me/question_banks/bank-copy', { libraryFolderId: 'new2' }],
      ['users/me/quizzes/quiz-copy', { folderId: 'new1' }],
    ]);
    expect(result).toEqual({ added: 2, failed: [] });
  });
});

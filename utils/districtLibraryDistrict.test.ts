import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ orgId: 'orono' }));
vi.mock('@/config/firebase', () => ({
  db: {},
  auth: {
    currentUser: {
      getIdTokenResult: () => Promise.resolve({ claims: { orgId: h.orgId } }),
    },
  },
}));

import { packageForMyDistrict } from '@/utils/districtLibraryDistrict';
import { quizFromPackage } from '@/utils/districtLibraryPublish';
import type { ReadDistrictPackage } from '@/utils/districtLibraryPackageReader';

const entry = (id: string, kind: 'questionBank' | 'quiz') => ({
  id,
  kind,
  title: id,
  path: `${id}.json`,
  questionCount: 0,
  pictures: [],
});
const pkg: ReadDistrictPackage = {
  warnings: [],
  picture: () => Promise.resolve(new Blob()),
  contents: {
    manifest: {
      format: 'spartboard-package',
      version: 1,
      title: 'Pack',
      generatedAt: 1,
      entries: [entry('bank-1', 'questionBank'), entry('quiz-1', 'quiz')],
    },
    files: {
      'bank-1': { id: 'bank-1', title: 'Bank', questions: [] },
      'quiz-1': {
        id: 'quiz-1',
        title: 'Quiz',
        questions: [],
        bankSlots: [{ id: 's1', bankId: 'bank-1', mode: 'random', count: 1 }],
      },
    },
  },
};

beforeEach(() => {
  h.orgId = 'orono';
});

describe('packageForMyDistrict', () => {
  it('leaves an Orono package as it is', async () => {
    expect((await packageForMyDistrict(pkg)).contents).toBe(pkg.contents);
  });

  it('puts another district in every item id', async () => {
    h.orgId = 'lakeview';
    const { manifest, files } = (await packageForMyDistrict(pkg)).contents;
    const ids = ['lakeview__bank-1', 'lakeview__quiz-1'];
    expect(manifest.entries.map((e) => e.id)).toEqual(ids);
    expect(Object.keys(files)).toEqual(ids);
    expect(ids.map((id) => files[id].id)).toEqual(ids);
    expect(files[ids[0]]).not.toHaveProperty('bankSlots');
  });

  it('keeps a quiz drawing from its own bank', async () => {
    h.orgId = 'lakeview';
    const { files } = (await packageForMyDistrict(pkg)).contents;
    const itemId = 'lakeview__bank-1';
    const ref = { itemId, syncGroupId: 'g1', ownerUid: 'u1', title: 'Bank' };
    const quiz = quizFromPackage(
      files['lakeview__quiz-1'],
      new Map(),
      new Map([[itemId, ref]]),
      1
    );
    expect(quiz.bankSlots).toEqual([
      expect.objectContaining({ bankId: itemId, syncGroupId: 'g1' }),
    ]);
  });
});

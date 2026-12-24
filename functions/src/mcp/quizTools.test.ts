import { beforeEach, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type * as admin from '../firebaseAdmin';
import type { ToolContext } from './activity';
import { registerQuizTools, restoreQuizRevision } from './quizTools';

const drive = vi.hoisted(() => ({
  files: new Map<string, unknown>(),
  trashed: [] as string[],
  failSave: false,
}));
vi.mock('./pictureUploads', () => ({
  checkPictures: () => Promise.resolve([]),
  copyPicturesTo: (_c: unknown, _t: string, folder: string, refs: string[]) =>
    Promise.resolve(
      refs.map((ref, i) => ({
        ref,
        driveId: `${folder}-${i + 1}`,
        name: `pic-${i + 1}.png`,
      }))
    ),
}));
vi.mock('./drive', () => ({
  trashDriveFile: (_t: string, id: string) => {
    drive.trashed.push(id);
    return Promise.resolve();
  },
  driveTokenFor: vi.fn(() => Promise.resolve('tok')),
  readDriveJson: vi.fn((_t: string, id: string) =>
    Promise.resolve(drive.files.get(id))
  ),
  saveQuizJson: vi.fn(
    (_t: string, content: { id: string }, id: string | null) => {
      if (drive.failSave) return Promise.reject(new Error('drive down'));
      const fileId = id ?? `file-${content.id}`;
      drive.files.set(fileId, content);
      return Promise.resolve(fileId);
    }
  ),
}));

type Data = Record<string, unknown>;

function fakeDb(seed: Record<string, Data> = {}) {
  const docs = new Map(Object.entries(seed));
  let seq = 0;
  const snap = (path: string) => ({
    id: path.split('/').pop(),
    exists: docs.has(path),
    data: () => docs.get(path),
    get: (k: string) => docs.get(path)?.[k],
  });
  const docRef = (path: string): Data => ({
    path,
    id: path.split('/').pop(),
    get: () => Promise.resolve(snap(path)),
  });
  const collection = (path: string): Data => {
    const query: Data = {
      orderBy: () => query,
      startAfter: () => query,
      limit: () => query,
      get: () => {
        const rows = [...docs.keys()]
          .filter(
            (k) =>
              k.startsWith(`${path}/`) &&
              k.split('/').length === path.split('/').length + 1
          )
          .map(snap)
          .sort(
            (a, b) =>
              Number(b.data()?.updatedAt ?? 0) -
              Number(a.data()?.updatedAt ?? 0)
          );
        return Promise.resolve({ docs: rows, size: rows.length });
      },
    };
    return {
      ...query,
      doc: (id?: string) => docRef(`${path}/${id ?? `auto${(seq += 1)}`}`),
    };
  };
  const db = {
    collection,
    doc: docRef,
    runTransaction: async <T>(fn: (tx: Data) => Promise<T>) =>
      fn({
        get: (ref: Data) => Promise.resolve(snap(ref.path as string)),
        set: (ref: Data, data: Data) =>
          docs.set(ref.path as string, {
            ...(docs.get(ref.path as string) ?? {}),
            ...data,
          }),
      }),
    batch: () => {
      const staged: [Data, Data][] = [];
      return {
        set: (ref: Data, data: Data) => staged.push([ref, data]),
        commit: () => {
          staged.forEach(([r, d]) => docs.set(r.path as string, d));
          return Promise.resolve();
        },
      };
    },
  };
  return { db, docs };
}

const mc = (n: number) => ({
  type: 'multiple_choice',
  text: `Question ${n}`,
  correct_answer: 'Right',
  incorrect_answers: ['Wrong'],
});

function ctxFor(db: unknown): ToolContext {
  return {
    db,
    uid: 'u1',
    email: 'u1@example.org',
    grantId: 'g',
  } as unknown as ToolContext;
}

async function connect(db: unknown) {
  const server = new McpServer({ name: 't', version: '1' });
  registerQuizTools(server, ctxFor(db));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'c', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return async (name: string, args: Data) => {
    const res = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    const text = res.content[0].text;
    return res.isError ? { error: text } : (JSON.parse(text) as Data);
  };
}

beforeEach(() => {
  drive.files.clear();
  drive.trashed = [];
  drive.failSave = false;
});

describe('quiz question pictures', () => {
  it('adds a picture as an image the question shows', async () => {
    const { db } = fakeDb();
    const call = await connect(db);
    const made = await call('create_quiz', {
      title: 'Cells',
      questions: [
        { ...mc(1), add_picture: 'picture:AAAAAAAAAAAAAAAA' },
        {
          ...mc(2),
          add_picture: 'picture:BBBBBBBBBBBBBBBB',
          picture_placement: 'in_question',
          picture_description: ' A bar chart of rainfall by month. ',
        },
        mc(3),
      ],
    });
    const file = drive.files.get(`file-${made.quiz_id as string}`) as {
      stimuli: Data[];
      questions: Data[];
    };
    expect(file.stimuli).toHaveLength(2);
    expect(file.stimuli[0]).toMatchObject({
      type: 'image',
      driveFileId: 'QuizStimuli-1',
      url: 'https://drive.google.com/file/d/QuizStimuli-1/view',
      label: 'pic-1.png',
    });
    expect(file.stimuli[0].placement).toBeUndefined();
    expect(file.stimuli[1].placement).toBe('inline');
    expect(file.stimuli[0].alt).toBeUndefined();
    expect(file.stimuli[1].alt).toBe('A bar chart of rainfall by month.');
    expect(file.questions[0].stimulusIds).toEqual([file.stimuli[0].id]);
    expect(file.questions[1].stimulusIds).toEqual([file.stimuli[1].id]);
    expect(file.questions[2].stimulusIds).toBeUndefined();
    expect(file.questions[0].add_picture).toBeUndefined();
  });

  it('skips a picture the question already has and writes no stimuli without pictures', async () => {
    const { db } = fakeDb();
    const call = await connect(db);
    const made = await call('create_quiz', {
      title: 'Cells',
      questions: [{ ...mc(1), add_picture: 'picture:AAAAAAAAAAAAAAAA' }, mc(2)],
    });
    const id = made.quiz_id as string;
    const before = drive.files.get(`file-${id}`) as { questions: Data[] };
    await call('update_quiz', {
      quiz_id: id,
      questions: [
        {
          ...mc(1),
          id: before.questions[0].id,
          add_picture: 'picture:AAAAAAAAAAAAAAAA',
        },
        { ...mc(2), id: before.questions[1].id },
      ],
    });
    const after = drive.files.get(`file-${id}`) as {
      stimuli: Data[];
      questions: Data[];
    };
    expect(after.stimuli).toHaveLength(1);
    expect(after.questions[0].stimulusIds).toHaveLength(1);

    const plain = await call('create_quiz', { title: 'P', questions: [mc(1)] });
    await call('update_quiz', {
      quiz_id: plain.quiz_id,
      questions: [mc(1)],
    });
    expect(
      'stimuli' in
        (drive.files.get(`file-${plain.quiz_id as string}`) as object)
    ).toBe(false);
  });

  it('trashes the copies when the Drive save fails', async () => {
    const { db } = fakeDb();
    const call = await connect(db);
    drive.failSave = true;
    const res = await call('create_quiz', {
      title: 'Cells',
      questions: [{ ...mc(1), add_picture: 'picture:AAAAAAAAAAAAAAAA' }],
    });
    expect(res.error).toBeTruthy();
    expect(drive.trashed).toEqual(['QuizStimuli-1']);
  });
});

describe.each([
  {
    label: 'quiz',
    create: 'create_quiz',
    get: 'get_quiz',
    list: 'list_quizzes',
    update: 'update_quiz',
    idKey: 'quiz_id',
    listKey: 'quizzes',
    collection: 'quizzes',
    folders: 'quiz_folders',
    itemType: 'quiz',
  },
  {
    label: 'question bank',
    create: 'create_question_bank',
    get: 'get_question_bank',
    list: 'list_question_banks',
    update: 'update_question_bank',
    idKey: 'bank_id',
    listKey: 'question_banks',
    collection: 'question_banks',
    folders: 'question_bank_folders',
    itemType: 'question_bank',
  },
])('$label tools', (k) => {
  async function created() {
    const fx = fakeDb();
    const call = await connect(fx.db);
    const a = await call(k.create, { title: 'Cells', questions: [mc(1)] });
    return { ...fx, call, id: a[k.idKey] as string };
  }

  describe('create', () => {
    it('saves to Drive, writes metadata, and logs the create', async () => {
      const { db, docs } = fakeDb();
      const call = await connect(db);
      const res = await call(k.create, {
        title: ' Cells ',
        questions: [mc(1), mc(2)],
      });
      expect(res.title).toBe('Cells');
      expect(res.question_count).toBe(2);
      expect(res.questions_missing_answer_key).toBe(0);
      expect(res.previous_version_revision_id).toBeUndefined();
      const id = res[k.idKey] as string;
      expect(docs.get(`users/u1/${k.collection}/${id}`)).toMatchObject({
        title: 'Cells',
        driveFileId: `file-${id}`,
      });
      expect(
        (drive.files.get(`file-${id}`) as { questions: unknown[] }).questions
      ).toHaveLength(2);
      const log = [...docs.entries()].find(([key]) =>
        key.startsWith('users/u1/claude_activity/')
      );
      expect(log?.[1]).toMatchObject({
        action: 'create',
        itemType: k.itemType,
      });
      expect(
        docs.get(
          `users/u1/claude_usage/${new Date().toISOString().slice(0, 10)}`
        )
      ).toMatchObject({ writes: 1 });
    });

    it('rejects a folder that does not exist without writing', async () => {
      const { db, docs } = fakeDb();
      const call = await connect(db);
      const res = await call(k.create, {
        title: 'T',
        folder_id: 'nope',
        questions: [mc(1)],
      });
      expect(res.error).toMatch(/Folder nope was not found/);
      expect(docs.size).toBe(0);
    });

    it('files the item in an existing folder', async () => {
      const { db, docs } = fakeDb({ [`users/u1/${k.folders}/f1`]: {} });
      const call = await connect(db);
      const res = await call(k.create, {
        title: 'T',
        folder_id: 'f1',
        questions: [mc(1)],
      });
      expect(res.folder_id).toBe('f1');
      expect(
        docs.get(`users/u1/${k.collection}/${res[k.idKey] as string}`)
      ).toMatchObject({ folderId: 'f1' });
    });

    it('fails schema validation for empty questions, a blank title or a bad language', async () => {
      const { db } = fakeDb();
      const call = await connect(db);
      expect(
        await call(k.create, { title: 'T', questions: [] })
      ).toHaveProperty('error');
      expect(
        await call(k.create, { title: '   ', questions: [mc(1)] })
      ).toHaveProperty('error');
      expect(
        await call(k.create, {
          title: 'T',
          language: 'not a tag!',
          questions: [mc(1)],
        })
      ).toHaveProperty('error');
    });

    it('rejects a multiple_choice question with no correct_answer', async () => {
      const { db, docs } = fakeDb();
      const call = await connect(db);
      const res = await call(k.create, {
        title: 'T',
        questions: [{ type: 'multiple_choice', text: 'No key' }],
      });
      expect(res.error).toMatch(/needs correct_answer/);
      expect(docs.size).toBe(0);
    });
  });

  describe('read tools', () => {
    it('get returns friendly questions', async () => {
      const { call, id } = await created();
      const res = await call(k.get, { [k.idKey]: id });
      expect(res.questions).toHaveLength(1);
      expect(res.shared_with_plc).toBe(false);
    });

    it('get reports an unknown id', async () => {
      const { call } = await created();
      const res = await call(k.get, { [k.idKey]: 'missing' });
      expect(res.error).toMatch(/not found/);
    });

    it('list filters by title search', async () => {
      const { call } = await created();
      const hit = await call(k.list, { search: 'cell' });
      expect(hit[k.listKey]).toHaveLength(1);
      const miss = await call(k.list, { search: 'zzz' });
      expect(miss[k.listKey]).toEqual([]);
      expect(miss.next_cursor).toBeNull();
    });
  });

  describe('update', () => {
    it('changes only passed fields and snapshots the previous version', async () => {
      const { call, id, docs } = await created();
      const res = await call(k.update, { [k.idKey]: id, title: 'Cells 2' });
      expect(res.title).toBe('Cells 2');
      expect(res.question_count).toBe(1);
      const revId = res.previous_version_revision_id as string;
      expect(revId).toBeTruthy();
      expect(
        [...docs.keys()].some((key) =>
          key.endsWith(`claude_revisions/${revId}`)
        )
      ).toBe(true);
    });

    it('replaces the question list and keeps ids that are passed back', async () => {
      const { call, id } = await created();
      const before = await call(k.get, { [k.idKey]: id });
      const qid = (before.questions as { id: string }[])[0].id;
      const res = await call(k.update, {
        [k.idKey]: id,
        questions: [{ ...mc(1), id: qid }, mc(2)],
      });
      expect(res.question_count).toBe(2);
      const after = await call(k.get, { [k.idKey]: id });
      expect((after.questions as { id: string }[])[0].id).toBe(qid);
    });

    it('rejects an unknown folder', async () => {
      const { call, id } = await created();
      expect(
        (await call(k.update, { [k.idKey]: id, folder_id: 'nope' })).error
      ).toMatch(/Folder nope/);
    });

    it('moves into a folder and back to top level with null', async () => {
      const { call, id, docs } = await created();
      docs.set(`users/u1/${k.folders}/f1`, {});
      const moved = await call(k.update, { [k.idKey]: id, folder_id: 'f1' });
      expect(moved.folder_id).toBe('f1');
      const back = await call(k.update, { [k.idKey]: id, folder_id: null });
      expect(back.folder_id).toBeNull();
    });

    it('refuses to edit an item shared with a PLC', async () => {
      const { call, id, docs } = await created();
      const path = `users/u1/${k.collection}/${id}`;
      docs.set(path, { ...(docs.get(path) as Data), sync: { plcId: 'p' } });
      const res = await call(k.update, { [k.idKey]: id, title: 'X' });
      expect(res.error).toMatch(/shared with a PLC/);
    });

    it('calls a linked District library copy read-only, not PLC-shared', async () => {
      const { call, id, docs } = await created();
      const path = `users/u1/${k.collection}/${id}`;
      docs.set(path, {
        ...(docs.get(path) as Data),
        sync: { groupId: 'district-item-1' },
        districtLinkedItemId: 'item-1',
      });
      const res = await call(k.update, { [k.idKey]: id, title: 'X' });
      expect(res.error).toMatch(/District library/);
      expect(res.error).not.toMatch(/PLC/);
    });

    it('reports an unknown id', async () => {
      const { call } = await created();
      const res = await call(k.update, { [k.idKey]: 'missing', title: 'X' });
      expect(res.error).toMatch(/not found/);
    });

    it('stops at the daily write cap', async () => {
      const { call, id, docs } = await created();
      docs.set(
        `users/u1/claude_usage/${new Date().toISOString().slice(0, 10)}`,
        { writes: 300 }
      );
      const res = await call(k.update, { [k.idKey]: id, title: 'X' });
      expect(res.error).toMatch(/Daily limit/);
    });
  });
});

describe('restoreQuizRevision', () => {
  const rev = (data: unknown, itemId = 'a1', itemType = 'quiz') =>
    ({
      get: (key: string) =>
        key === 'data' ? data : key === 'itemType' ? itemType : itemId,
    }) as unknown as admin.firestore.DocumentSnapshot;

  it('explains a revision that was too large to keep', async () => {
    const { db } = fakeDb();
    await expect(
      restoreQuizRevision(ctxFor(db), rev({ content: null, tooLarge: true }))
    ).rejects.toThrow(/too large/);
  });

  it('writes the old content back under the current id', async () => {
    const { db } = fakeDb();
    const call = await connect(db);
    const made = await call('create_quiz', {
      title: 'New',
      questions: [mc(1)],
    });
    const id = made.quiz_id as string;
    const old = {
      id: 'stale',
      title: 'Old',
      questions: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const res = await restoreQuizRevision(
      ctxFor(db),
      rev({ content: old }, id)
    );
    expect(res).toMatchObject({ quiz_id: id, title: 'Old' });
    expect(res.previous_version_revision_id).toBeTruthy();
  });

  it('restores a question bank revision', async () => {
    const { db } = fakeDb();
    const call = await connect(db);
    const made = await call('create_question_bank', {
      title: 'Bank',
      questions: [mc(1)],
    });
    const id = made.bank_id as string;
    const old = {
      id,
      title: 'Old bank',
      questions: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const res = await restoreQuizRevision(
      ctxFor(db),
      rev({ content: old }, id, 'question_bank')
    );
    expect(res).toMatchObject({ bank_id: id, title: 'Old bank' });
  });
});

describe('DOK levels', () => {
  const admin = { 'admins/u1@example.org': {} };
  const fileOf = (id: string) =>
    drive.files.get(`file-${id}`) as { questions: Data[] };

  it('saves and returns dok', async () => {
    const call = await connect(fakeDb(admin).db);
    const res = await call('create_quiz', {
      title: 'T',
      questions: [{ ...mc(1), dok: 2 }, mc(2)],
    });
    expect(res.not_saved).toBeUndefined();
    const id = res.quiz_id as string;
    expect(fileOf(id).questions.map((q) => q.dok)).toEqual([2, undefined]);
    const got = await call('get_quiz', { quiz_id: id });
    expect((got.questions as Data[]).map((q) => q.dok)).toEqual([2, undefined]);
  });

  it('keeps dok when omitted and clears it on null', async () => {
    const call = await connect(fakeDb(admin).db);
    const res = await call('create_question_bank', {
      title: 'T',
      questions: [
        { ...mc(1), dok: 3 },
        { ...mc(2), dok: 1 },
      ],
    });
    const id = res.bank_id as string;
    const [a, b] = fileOf(id).questions;
    await call('update_question_bank', {
      bank_id: id,
      questions: [
        { ...mc(1), id: a.id },
        { ...mc(2), id: b.id, dok: null },
      ],
    });
    expect(fileOf(id).questions.map((q) => q.dok)).toEqual([3, undefined]);
  });

  it('rejects a level outside 1-4', async () => {
    const call = await connect(fakeDb(admin).db);
    for (const dok of [0, 5, 2.5]) {
      expect(
        await call('create_quiz', {
          title: 'T',
          questions: [{ ...mc(1), dok }],
        })
      ).toHaveProperty('error');
    }
  });

  it('saves dok for a teacher who is not an admin', async () => {
    const call = await connect(fakeDb().db);
    const res = await call('create_quiz', {
      title: 'T',
      questions: [{ ...mc(1), dok: 2 }],
    });
    expect(res.not_saved).toBeUndefined();
    expect(fileOf(res.quiz_id as string).questions[0].dok).toBe(2);
  });
});

describe('explanations', () => {
  const admin = { 'admins/u1@example.org': {} };
  const fileOf = (id: string) =>
    drive.files.get(`file-${id}`) as { questions: Data[] };
  const explained = {
    ...mc(1),
    explanation: ' Because. ',
    option_explanations: [
      { option: 'Right', explanation: 'Yes.' },
      { option: 'Wrong', explanation: 'Mixes up the terms.' },
    ],
  };

  it('saves and returns question and choice explanations', async () => {
    const call = await connect(fakeDb(admin).db);
    const res = await call('create_quiz', {
      title: 'T',
      questions: [explained],
    });
    const id = res.quiz_id as string;
    expect(fileOf(id).questions[0]).toMatchObject({
      explanation: 'Because.',
      optionExplanations: { Right: 'Yes.', Wrong: 'Mixes up the terms.' },
    });
    const got = await call('get_quiz', { quiz_id: id });
    expect((got.questions as Data[])[0]).toMatchObject({
      explanation: 'Because.',
      option_explanations: [
        { option: 'Right', explanation: 'Yes.' },
        { option: 'Wrong', explanation: 'Mixes up the terms.' },
      ],
    });
  });

  it('keeps them when omitted, drops a renamed choice, clears on null', async () => {
    const call = await connect(fakeDb(admin).db);
    const res = await call('create_quiz', {
      title: 'T',
      questions: [explained],
    });
    const id = res.quiz_id as string;
    const qid = fileOf(id).questions[0].id;
    await call('update_quiz', {
      quiz_id: id,
      questions: [{ ...mc(1), id: qid, incorrect_answers: ['Other'] }],
    });
    expect(fileOf(id).questions[0]).toMatchObject({
      explanation: 'Because.',
      optionExplanations: { Right: 'Yes.' },
    });
    await call('update_quiz', {
      quiz_id: id,
      questions: [
        { ...mc(1), id: qid, explanation: null, option_explanations: null },
      ],
    });
    expect(fileOf(id).questions[0].explanation).toBeUndefined();
    expect(fileOf(id).questions[0].optionExplanations).toBeUndefined();
  });

  it('rejects a choice that is not on the question', async () => {
    const call = await connect(fakeDb(admin).db);
    const res = await call('create_quiz', {
      title: 'T',
      questions: [
        {
          ...mc(1),
          option_explanations: [{ option: 'Nope', explanation: 'x' }],
        },
      ],
    });
    expect(res.error).toMatch(/not one of its choices/);
  });

  it('saves them for a teacher who is not an admin', async () => {
    const call = await connect(fakeDb().db);
    const res = await call('create_quiz', {
      title: 'T',
      questions: [{ ...explained, dok: 2 }],
    });
    expect(res.not_saved).toBeUndefined();
    const q = fileOf(res.quiz_id as string).questions[0];
    expect(q.explanation).toBe('Because.');
    expect(q.optionExplanations).toBeDefined();
  });
});

describe('dok and explanations for every teacher', () => {
  it('returns saved values and keeps them on update', async () => {
    const fx = fakeDb();
    const call = await connect(fx.db);
    const res = await call('create_quiz', { title: 'T', questions: [mc(1)] });
    const id = res.quiz_id as string;
    const file = drive.files.get(`file-${id}`) as { questions: Data[] };
    Object.assign(file.questions[0], { dok: 2, explanation: 'Because.' });
    const got = await call('get_quiz', { quiz_id: id });
    const q = (got.questions as Data[])[0];
    expect(q).toMatchObject({ dok: 2, explanation: 'Because.' });
    const upd = await call('update_quiz', { quiz_id: id, questions: [q] });
    expect(upd.not_saved).toBeUndefined();
    const saved = (drive.files.get(`file-${id}`) as { questions: Data[] })
      .questions[0];
    expect(saved).toMatchObject({ dok: 2, explanation: 'Because.' });
  });
});

describe('answer order lock gate', () => {
  const locked = {
    type: 'multiple_choice',
    text: 'Even numbers?',
    correct_answer: '6',
    incorrect_answers: ['2', '4', 'All of the above'],
    keep_choice_order: true,
    choices_in_order: ['2', '4', '6', 'All of the above'],
  };
  const saved = (made: Data) =>
    (drive.files.get(`file-${made.quiz_id as string}`) as { questions: Data[] })
      .questions[0];

  it('drops the lock for a teacher without the flag', async () => {
    const { db } = fakeDb();
    const call = await connect(db);
    const made = await call('create_quiz', {
      title: 'Evens',
      questions: [locked],
    });
    expect(saved(made).keepOptionOrder).toBeUndefined();
    expect(saved(made).optionOrder).toBeUndefined();
  });

  it('saves the lock and order for a teacher with the flag', async () => {
    const { db } = fakeDb({ 'admins/u1@example.org': {} });
    const call = await connect(db);
    const made = await call('create_quiz', {
      title: 'Evens',
      questions: [locked],
    });
    expect(saved(made).keepOptionOrder).toBe(true);
    expect(saved(made).optionOrder).toEqual([1, 2, 0, 3]);
  });

  it('lets a teacher who lost the flag keep editing an already-locked question', async () => {
    const { db, docs } = fakeDb({ 'admins/u1@example.org': {} });
    const call = await connect(db);
    const made = await call('create_quiz', {
      title: 'Evens',
      questions: [locked],
    });
    const file = () =>
      drive.files.get(`file-${made.quiz_id as string}`) as {
        questions: Data[];
      };
    const id = file().questions[0].id;
    docs.delete('admins/u1@example.org');
    const res = await call('update_quiz', {
      quiz_id: made.quiz_id,
      questions: [
        {
          ...locked,
          id,
          correct_answer: '6',
          incorrect_answers: ['2', '4', 'None'],
          choices_in_order: ['2', '4', '6', 'None'],
        },
      ],
    });
    expect(res.error).toBeUndefined();
    expect(file().questions[0].keepOptionOrder).toBe(true);
    expect(file().questions[0].optionOrder).toEqual([1, 2, 0, 3]);
  });
});

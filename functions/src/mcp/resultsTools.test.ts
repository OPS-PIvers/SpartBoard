import { describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ToolContext } from './activity';
import { makeStubFirestore } from '../testing/stubFirestore';
import { registerResultsTools } from './resultsTools';

vi.mock('../quizSessionContent', () => ({
  withQuizSessionContent: (_ref: unknown, data: unknown) =>
    Promise.resolve(data),
}));
vi.mock('../quizGradeDocs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../quizGradeDocs')>()),
  quizGradesOf: () => Promise.resolve(new Map()),
}));

vi.mock('./drive', () => ({
  driveTokenFor: () => Promise.resolve('token'),
  readDriveJson: () =>
    Promise.resolve({
      questions: [{ id: 'w1', type: 'free-response', points: 4, text: 'Why?' }],
    }),
}));

type Data = Record<string, unknown>;

function fakeDb(sessions: Map<string, Data>) {
  const snap = (id: string): Data => ({
    id,
    exists: true,
    data: () => sessions.get(id),
    get: (k: string) => sessions.get(id)?.[k],
    ref: {
      id,
      collection: () => ({
        where: () => ({ get: () => Promise.resolve({ docs: [] }) }),
      }),
    },
  });
  const query = (max: number): Data => ({
    where: () => query(max),
    select: () => query(max),
    orderBy: () => query(max),
    limit: (n: number) => query(n),
    get: () =>
      Promise.resolve({
        docs: [...sessions.keys()].sort().slice(0, max).map(snap),
      }),
  });
  return {
    getAll: (...refs: { id: string }[]) =>
      Promise.resolve(refs.map((r) => snap(r.id))),
    collection: () => query(Infinity),
    doc: () => ({ get: () => Promise.resolve({ data: () => undefined }) }),
  };
}

describe('get_quiz_results_summary', () => {
  it('summarizes the newest assignments of a quiz assigned many times', async () => {
    const sessions = new Map<string, Data>();
    for (let i = 0; i < 60; i += 1)
      sessions.set(`s${String(i).padStart(2, '0')}`, { startedAt: i + 1 });
    const server = new McpServer({ name: 'test', version: '1' });
    registerResultsTools(server, {
      db: fakeDb(sessions),
      uid: 'u1',
    } as unknown as ToolContext);
    const client = new Client({ name: 'c', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    const res = await client.callTool({
      name: 'get_quiz_results_summary',
      arguments: { quiz_id: 'q1' },
    });
    const body = JSON.parse((res.content as { text: string }[])[0].text) as {
      assignments: { assignment_id: string }[];
    };
    expect(body.assignments.map((x) => x.assignment_id)).toEqual([
      's59',
      's58',
      's57',
      's56',
      's55',
    ]);
  });

  it('scores out of the points the assignment synced to', async () => {
    const seed: Record<string, Data> = {
      'quiz_sessions/s1': {
        teacherUid: 'u1',
        quizId: 'q1',
        publicQuestions: [{ id: 'w1', type: 'free-response', points: 10 }],
      },
      'users/u1/quiz_assignments/s1': {
        quizDriveFileId: 'file1',
        syncedPoints: { version: 2, at: 5, points: { w1: 10 } },
      },
    };
    for (let i = 0; i < 5; i += 1)
      seed[`quiz_sessions/s1/responses/r${i}`] = {
        studentUid: `r${i}`,
        status: 'completed',
        answers: [{ questionId: 'w1', answer: 'Because', answeredAt: 1 }],
        grading: { w1: { pointsAwarded: 5, pointsMax: 10 } },
      };
    const server = new McpServer({ name: 'test', version: '1' });
    registerResultsTools(server, {
      db: makeStubFirestore(seed).db,
      uid: 'u1',
    } as unknown as ToolContext);
    const client = new Client({ name: 'c', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    const res = await client.callTool({
      name: 'get_quiz_results_summary',
      arguments: { quiz_id: 'q1', assignment_id: 's1' },
    });
    const body = JSON.parse((res.content as { text: string }[])[0].text) as {
      assignments: Data[];
    };
    expect(body.assignments[0]).toMatchObject({
      average_percent: 50,
      questions: [{ question_id: 'w1', points: 10 }],
    });
  });
});

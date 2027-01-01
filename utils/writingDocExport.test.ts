// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  exportWritingDocs,
  writingDocFolder,
  writingDocHtml,
  writingDocStudents,
  type WritingDocStudent,
} from './writingDocExport';
import type { WritingResultRow } from './writingGrading';

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const student = (id: string, name: string): WritingDocStudent => ({
  studentUid: id,
  name,
  draftId: '1',
});
const STUDENTS = [
  student('a', 'Chen, Liam'),
  student('b', 'Johnson, Noah'),
  student('c', 'Martinez, Ava'),
];
const drive = (fail: (name: string) => Error | null) => ({
  createGoogleDocFromHtml: vi.fn((name: string) => {
    const error = fail(name);
    return error
      ? Promise.reject(error)
      : Promise.resolve({ id: name, webViewLink: `link:${name}` });
  }),
  getFolderPath: vi.fn(() => Promise.resolve('folder-id')),
});
const loadHtml = () => Promise.resolve('<p>Final <b>text</b></p>');

describe('writing Doc export', () => {
  it('holds the final text only', () => {
    expect(writingDocHtml('<p>Final <script>x()</script>text</p>')).toBe(
      '<html><head><meta charset="utf-8"></head><body><p>Final text</p></body></html>'
    );
  });

  it('exports only students with submitted work', () => {
    const rows = [
      {
        studentUid: 'a',
        name: 'Chen, Liam',
        response: { draftCount: 2, latestDraftId: '2' },
      },
      { studentUid: 'b', name: 'Johnson, Noah', response: { draftCount: 0 } },
      { studentUid: 'c', name: 'Martinez, Ava', response: null },
    ] as unknown as WritingResultRow[];
    expect(writingDocStudents(rows)).toEqual([
      { studentUid: 'a', name: 'Chen, Liam', draftId: '2' },
    ]);
  });

  it('keeps a slash in the title from nesting folders', () => {
    expect(writingDocFolder('Unit 1/2')).toBe('Writing/Unit 1-2');
  });

  it('carries on past one failure and reports that student', async () => {
    const d = drive((name) =>
      name.includes('Johnson') ? new Error('500') : null
    );
    const run = await exportWritingDocs({
      title: 'Essay',
      students: STUDENTS,
      drive: d,
      loadHtml,
    });
    expect(run.failed).toEqual([STUDENTS[1]]);
    expect(run.docUrls).toEqual([
      'link:Essay - Chen, Liam',
      'link:Essay - Martinez, Ava',
    ]);
    expect(run.folderUrl).toBe(
      'https://drive.google.com/drive/folders/folder-id'
    );
    expect(run.needsAccess).toBe(false);
  });

  it('stops on lost Drive access and keeps the rest to retry', async () => {
    const d = drive((name) =>
      name.includes('Johnson')
        ? new Error('Failed to create Google Doc: 403')
        : null
    );
    const run = await exportWritingDocs({
      title: 'Essay',
      students: STUDENTS,
      drive: d,
      loadHtml,
    });
    expect(run.needsAccess).toBe(true);
    expect(run.failed).toEqual([STUDENTS[1], STUDENTS[2]]);
    expect(d.createGoogleDocFromHtml).toHaveBeenCalledTimes(2);
  });

  it('counts a draft that cannot be read as not exported', async () => {
    const run = await exportWritingDocs({
      title: 'Essay',
      students: [STUDENTS[0]],
      drive: drive(() => null),
      loadHtml: () => Promise.reject(new Error('This draft is gone.')),
    });
    expect(run.failed).toEqual([STUDENTS[0]]);
    expect(run.folderUrl).toBeNull();
  });
});

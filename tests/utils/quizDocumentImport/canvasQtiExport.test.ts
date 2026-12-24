import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import {
  readCartridgeBanks,
  readCourseMaterials,
  readQuizDocument,
} from '@/utils/quizDocumentImport';
import { documentKind } from '@/utils/quizDocumentImport/fileKind';

const FIXTURE = join(__dirname, 'fixtures', 'canvasQti');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const DECOY_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9]);

async function canvasExport(
  extra: Record<string, Uint8Array> = {}
): Promise<File> {
  const zip = new JSZip();
  for (const [path, body] of Object.entries(extra)) zip.file(path, body);
  for (const path of [
    'imsmanifest.xml',
    'g7c1/assessment_meta.xml',
    'g7c1/g7c1.xml',
  ])
    zip.file(path, readFileSync(join(FIXTURE, path), 'utf8'));
  zip.file('web_resources/Uploaded Media/cell.png', PNG);
  const blob = await zip.generateAsync({ type: 'blob' });
  return new File([blob], 'cells-check-quiz-export.zip');
}

describe('a Canvas QTI quiz export (.zip)', () => {
  it('is read as an LMS export', () => {
    expect(documentKind(new File(['PK'], 'quiz-export.zip'))).toBe('cartridge');
  });

  it('reads every question with the answers Canvas marked', async () => {
    const quiz = await readQuizDocument(await canvasExport(), {
      multiAnswer: true,
    });
    expect(quiz.title).toBe('Cells Check');
    expect(
      quiz.questions.map((q) => [q.type, q.text, q.correctAnswer])
    ).toEqual([
      ['MC', 'Which part of the cell is shown?', 'Nucleus'],
      ['MC', 'Plant cells have a cell wall.', 'True'],
      [
        'MA',
        'Which of these are found in animal cells?',
        expect.stringMatching(/Mitochondria.*Cell membrane/),
      ],
      ['FIB', 'The control center of the cell is the ___.', 'nucleus'],
      ['free-response', 'Explain how a cell gets energy.', ''],
    ]);
    expect(quiz.questions[2].correctAnswer).not.toContain('Chloroplasts');
    expect(quiz.warnings).toEqual([]);
  });

  it('takes the picture from the percent-encoded file base path', async () => {
    const quiz = await readQuizDocument(
      await canvasExport({ 'decoy/cell.png': DECOY_PNG }),
      { multiAnswer: true }
    );
    expect(quiz.images).toHaveLength(1);
    expect(quiz.images[0].blob.size).toBe(PNG.length);
    expect(quiz.questions[0].imageIds).toEqual([quiz.images[0].id]);
    expect(quiz.questions[0].warnings).toEqual([]);
  });

  it('says it is not an LMS export when the zip has no manifest', async () => {
    const zip = new JSZip();
    zip.file('notes.txt', 'hello');
    const file = new File(
      [await zip.generateAsync({ type: 'blob' })],
      'notes.zip'
    );
    await expect(readQuizDocument(file)).rejects.toThrow(
      'That doesn’t look like an LMS export. Upload the .imscc or .zip file your LMS gave you.'
    );
  });

  it('says it is not an LMS export when the file is not a zip at all', async () => {
    await expect(
      readQuizDocument(new File(['plain text'], 'renamed.zip'))
    ).rejects.toThrow(/LMS export/);
  });
});

describe('the not-an-LMS-export message', () => {
  const noManifest = async (name: string): Promise<File> => {
    const zip = new JSZip();
    zip.file('notes.txt', 'hello');
    return new File([await zip.generateAsync({ type: 'blob' })], name);
  };

  it('names .zip only on the flagged quiz and bank reader', async () => {
    await expect(
      readQuizDocument(await noManifest('notes.zip'))
    ).rejects.toThrow(
      'That doesn’t look like an LMS export. Upload the .imscc or .zip file your LMS gave you.'
    );
  });

  it('names only .imscc on the Schoology export and whole course readers', async () => {
    const imsccOnly =
      'That doesn’t look like an LMS export. Upload the .imscc file your LMS gave you.';
    await expect(
      readCartridgeBanks(await noManifest('course.imscc'), 'x')
    ).rejects.toThrow(imsccOnly);
    await expect(
      readCourseMaterials(await noManifest('course.imscc'), 'x')
    ).rejects.toThrow(imsccOnly);
  });
});

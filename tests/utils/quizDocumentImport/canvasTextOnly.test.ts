import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import {
  CartridgeReadError,
  extractedToQuizData,
  readCartridgeBanks,
  readQuizDocument,
} from '@/utils/quizDocumentImport';

const FIXTURE = join(__dirname, 'fixtures', 'canvasQti');
const read = (path: string) => readFileSync(join(FIXTURE, path), 'utf8');

const textItem = (ident: string, body: string): string => `
  <item ident="${ident}" title="Question">
    <itemmetadata><qtimetadata><qtimetadatafield>
      <fieldlabel>question_type</fieldlabel><fieldentry>text_only_question</fieldentry>
    </qtimetadatafield></qtimetadata></itemmetadata>
    <presentation><material><mattext texttype="text/html">${body}</mattext></material></presentation>
  </item>`;

const before = (xml: string, ident: string, item: string): string =>
  xml.replace(`<item ident="${ident}"`, `${item}<item ident="${ident}"`);

async function exportWith(
  edit: (xml: string) => string,
  extra: Record<string, string | Uint8Array> = {}
): Promise<File> {
  const zip = new JSZip();
  zip.file('imsmanifest.xml', read('imsmanifest.xml'));
  zip.file('g7c1/assessment_meta.xml', read('g7c1/assessment_meta.xml'));
  zip.file('g7c1/g7c1.xml', edit(read('g7c1/g7c1.xml')));
  zip.file(
    'web_resources/Uploaded Media/cell.png',
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
  );
  for (const [path, body] of Object.entries(extra)) zip.file(path, body);
  return new File(
    [await zip.generateAsync({ type: 'blob' })],
    'quiz-export.zip'
  );
}

describe('Canvas text-only items', () => {
  it('shares each text with the questions up to the next one', async () => {
    const quiz = await readQuizDocument(
      await exportWith((xml) =>
        before(
          before(
            xml,
            'q102',
            textItem('t1', '&lt;p&gt;Plants make food.&lt;/p&gt;')
          ),
          'q104',
          textItem('t2', '&lt;p&gt;Read about the nucleus.&lt;/p&gt;')
        )
      ),
      { multiAnswer: true }
    );
    expect(quiz.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5]);
    expect(quiz.texts).toEqual([
      { id: 'text-1', text: 'Plants make food.', label: 'Passage 1' },
      { id: 'text-2', text: 'Read about the nucleus.', label: 'Passage 2' },
    ]);
    expect(quiz.questions.map((q) => q.sharedTextId)).toEqual([
      undefined,
      'text-1',
      'text-1',
      'text-2',
      'text-2',
    ]);

    const data = extractedToQuizData(quiz);
    const [first, second] = data.stimuli ?? [];
    expect(data.questions.map((q) => q.stimulusIds)).toEqual([
      ['img-1'],
      [first.id],
      [first.id],
      [second.id],
      [second.id],
    ]);
  });

  it('stops at the end of the section', async () => {
    const quiz = await readQuizDocument(
      await exportWith((xml) => {
        const grouped = xml
          .replace(
            '<item ident="q102"',
            '<section ident="group"><item ident="q102"'
          )
          .replace('<item ident="q104"', '</section><item ident="q104"');
        return before(grouped, 'q102', textItem('t1', 'Group directions'));
      }),
      { multiAnswer: true }
    );
    expect(quiz.questions.map((q) => q.sharedTextId)).toEqual([
      undefined,
      'text-1',
      'text-1',
      undefined,
      undefined,
    ]);
  });

  it('shows a picture in the text on each question that uses it', async () => {
    const quiz = await readQuizDocument(
      await exportWith(
        (xml) =>
          before(
            xml,
            'q104',
            textItem(
              't1',
              '&lt;p&gt;Look.&lt;/p&gt;&lt;img src="%24IMS-CC-FILEBASE%24/map.png"&gt;'
            )
          ),
        {
          'web_resources/map.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 5]),
        }
      ),
      { multiAnswer: true }
    );
    expect(quiz.images).toHaveLength(2);
    expect(quiz.questions[3].imageIds).toEqual(quiz.questions[4].imageIds);
    expect(quiz.questions[3].imageIds).toHaveLength(1);
  });

  it('keeps the shared text on an imported bank', async () => {
    const file = await exportWith((xml) =>
      before(xml, 'q101', textItem('t1', 'Use the diagram.'))
    );
    const zip = await new JSZip().loadAsync(file);
    zip.file(
      'imsmanifest.xml',
      read('imsmanifest.xml').replace(
        'type="imsqti_xmlv1p2"',
        'type="imsqti_xmlv1p2/imscc_xmlv1p2/assessment"'
      )
    );
    const { banks } = await readCartridgeBanks(
      await zip.generateAsync({ type: 'blob' }),
      'x',
      { read: 'tests' }
    );
    expect(banks[0].questions).toHaveLength(5);
    expect(banks[0].texts?.map((t) => t.text)).toEqual(['Use the diagram.']);
  });
});

describe('the reason an export could not be read', () => {
  const reasonOf = (file: File): Promise<unknown> =>
    readQuizDocument(file).then(
      () => null,
      (err: unknown) => (err instanceof CartridgeReadError ? err.reason : err)
    );

  it('separates a file that is no export from one with no questions', async () => {
    await expect(reasonOf(new File(['text'], 'a.zip'))).resolves.toBe(
      'not-an-export'
    );
    const onlyText = await exportWith((xml) =>
      xml.replace(
        /<item [\s\S]*<\/item>/,
        textItem('t1', 'Nothing to answer here.')
      )
    );
    await expect(reasonOf(onlyText)).resolves.toBe('no-questions');
  });
});

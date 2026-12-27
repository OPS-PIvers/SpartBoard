import { describe, expect, it, vi } from 'vitest';
import {
  MAX_PICTURE_BYTES,
  MAX_PICTURE_CHARS,
  MAX_PICTURES,
  collectPictures,
  inboxRequest,
  shortenInlinePictures,
  sniffPicture,
  toBase64,
} from './payload';
import type { SchoologyRead } from './readResult';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const origin = 'https://orono.schoology.com';
const JPEG_SMALL = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);

describe('collectPictures', () => {
  it("copies Schoology's own pictures and skips the rest", async () => {
    const asked: string[] = [];
    const get = (url: string) => {
      asked.push(url);
      if (url.endsWith('/missing'))
        return Promise.resolve(new Response('', { status: 404 }));
      if (url.endsWith('/vector'))
        return Promise.resolve(
          new Response('<svg/>', {
            headers: { 'Content-Type': 'image/svg+xml' },
          })
        );
      return Promise.resolve(
        new Response(PNG, { headers: { 'Content-Type': 'image/png' } })
      );
    };
    const pictures = await collectPictures(
      [
        `${origin}/file_download/a`,
        'https://elsewhere.test/b.png',
        `${origin}/missing`,
        `${origin}/vector`,
      ],
      get,
      origin
    );
    expect(pictures).toEqual([
      {
        id: `${origin}/file_download/a`,
        mime: 'image/png',
        name: 'Image 1',
        data: toBase64(PNG),
      },
    ]);
    expect(asked).not.toContain('https://elsewhere.test/b.png');
  });
});

describe('the signed-in page fetch', () => {
  it("only reaches https links on the page's own Schoology host", async () => {
    const asked: string[] = [];
    const handedOn: string[] = [];
    const urls = [
      'http://orono.schoology.com/file_download/a',
      'https://orono.schoology.com.evil.test/file_download/b',
      'https://evil.test/file_download/c',
      'https://orono.schoology.com:8443/file_download/d',
      'javascript:alert(1)',
      'file:///etc/passwd',
      `${origin}/file_download/e`,
    ];
    await collectPictures(
      urls,
      (url) => {
        asked.push(url);
        return Promise.resolve(new Response(PNG));
      },
      origin,
      {
        elsewhere: (url) => {
          handedOn.push(url);
          return Promise.resolve(null);
        },
      }
    );
    expect(asked).toEqual([`${origin}/file_download/e`]);
    expect(handedOn).not.toContain('javascript:alert(1)');
    expect(handedOn).not.toContain('file:///etc/passwd');
  });
});

describe('pictures from elsewhere', () => {
  const LEARNOSITY = 'https://assets.learnosity.com/organisations/1/a.png';

  it("gets an Assessment's Learnosity picture through the worker", async () => {
    const asked: string[] = [];
    const pictures = await collectPictures(
      [LEARNOSITY],
      () => Promise.reject(new Error('page fetch')),
      origin,
      {
        elsewhere: (url) => {
          asked.push(url);
          return Promise.resolve(PNG);
        },
      }
    );
    expect(asked).toEqual([LEARNOSITY]);
    expect(pictures.map((p) => p.id)).toEqual([LEARNOSITY]);
  });

  it("asks the worker when Schoology's own file fails in the page", async () => {
    const url = `${origin}/file_download/a`;
    const pictures = await collectPictures(
      [url],
      () => Promise.reject(new TypeError('CORS')),
      origin,
      { elsewhere: () => Promise.resolve(PNG) }
    );
    expect(pictures).toHaveLength(1);
  });

  it('redraws an SVG and an oversized picture, and skips one it cannot redraw', async () => {
    const SVG = new TextEncoder().encode('<svg xmlns="x"/>');
    const big = new Uint8Array(MAX_PICTURE_BYTES + 10);
    big.set(PNG);
    const files: Record<string, Uint8Array<ArrayBuffer>> = {
      [`${origin}/svg`]: SVG,
      [`${origin}/big`]: big,
      [`${origin}/bad`]: new Uint8Array([1, 2, 3]),
    };
    const convert = vi.fn((bytes: Uint8Array) =>
      Promise.resolve(bytes[0] === 1 ? null : JPEG_SMALL)
    );
    const pictures = await collectPictures(
      Object.keys(files),
      (url) => Promise.resolve(new Response(new Uint8Array(files[url]))),
      origin,
      { convert }
    );
    expect(pictures.map((p) => [p.id, p.mime])).toEqual([
      [`${origin}/svg`, 'image/jpeg'],
      [`${origin}/big`, 'image/jpeg'],
    ]);
    expect(convert).toHaveBeenCalledTimes(3);
  });

  it('redraws a picture that would overflow the request instead of dropping it', async () => {
    const big = new Uint8Array(MAX_PICTURE_BYTES - 10);
    big.set(PNG);
    const count = Math.ceil(MAX_PICTURE_CHARS / ((big.length / 3) * 4)) + 1;
    const urls = Array.from({ length: count }, (_, i) => `${origin}/p${i}`);
    const pictures = await collectPictures(
      urls,
      () => Promise.resolve(new Response(big)),
      origin,
      { convert: () => Promise.resolve(JPEG_SMALL) }
    );
    expect(pictures).toHaveLength(count);
    expect(pictures.at(-1)?.mime).toBe('image/jpeg');
  });
});

describe('pasted pictures', () => {
  it('gives each a short id and decodes it without a download', async () => {
    const pasted = `data:image/png;base64,${toBase64(PNG)}`;
    const read = {
      quiz: {
        title: 'T',
        questions: [
          {
            number: 1,
            text: 'Q',
            type: 'MC',
            options: [],
            correctAnswer: '',
            imageIds: [pasted, `${origin}/file_download/a`],
            warnings: [],
          },
        ],
        images: [],
        warnings: [],
      },
      imageUrls: [pasted, `${origin}/file_download/a`],
      unsupported: [],
      settings: {},
    } as SchoologyRead;
    const { read: short, inline } = shortenInlinePictures(read);
    expect(short.imageUrls).toEqual(['inline:1', `${origin}/file_download/a`]);
    expect(short.quiz.questions[0].imageIds).toEqual(short.imageUrls);
    const asked: string[] = [];
    const pictures = await collectPictures(
      ['inline:1'],
      (url) => {
        asked.push(url);
        return Promise.reject(new Error('no download'));
      },
      origin,
      { inline }
    );
    expect(asked).toEqual([]);
    expect(pictures).toEqual([
      {
        id: 'inline:1',
        mime: 'image/png',
        name: 'Image 1',
        data: toBase64(PNG),
      },
    ]);
  });

  it('leaves a read with no pasted pictures as it is', () => {
    const read = { imageUrls: [`${origin}/x`] } as SchoologyRead;
    expect(shortenInlinePictures(read).read).toBe(read);
  });
});

describe('inboxRequest image cap', () => {
  it('keeps the first 50 images on a question and says so', () => {
    const ids = Array.from({ length: 52 }, (_, i) => `${origin}/f/${i}`);
    const read = {
      quiz: {
        title: 'T',
        questions: [
          {
            number: 1,
            text: 'Q',
            type: 'Matching',
            options: [],
            correctAnswer: '',
            imageIds: ids,
            warnings: [],
          },
        ],
        images: [],
        warnings: [],
      },
      imageUrls: ids,
      unsupported: [],
      settings: {},
    } as SchoologyRead;
    const request = inboxRequest(
      { kind: 'testQuiz', itemId: '1', title: 'T' },
      read,
      null,
      [],
      `${origin}/assignment/1`
    );
    const [q] = request.quiz.questions as SchoologyRead['quiz']['questions'];
    expect(q.imageIds).toEqual(ids.slice(0, 50));
    expect(q.warnings).toEqual([
      '50 image limit reached. Additional images were skipped.',
    ]);
  });
});

describe('picture checks the server repeats', () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  const WEBP = new Uint8Array(
    [...'RIFF']
      .map((c) => c.charCodeAt(0))
      .concat(
        [0, 0, 0, 0],
        [...'WEBP'].map((c) => c.charCodeAt(0))
      )
  );

  it('takes the type from the bytes, not the label', async () => {
    expect(sniffPicture(WEBP)).toBe('image/webp');
    expect(sniffPicture(new Uint8Array())).toBeNull();
    const labelled = (body: Uint8Array<ArrayBuffer>) => () =>
      Promise.resolve(
        new Response(body, { headers: { 'Content-Type': 'image/jpeg' } })
      );
    const [webp] = await collectPictures(
      [`${origin}/a`],
      labelled(WEBP),
      origin
    );
    expect(webp.mime).toBe('image/webp');
    expect(
      await collectPictures([`${origin}/b`], labelled(new Uint8Array()), origin)
    ).toEqual([]);
    expect(
      await collectPictures(
        [`${origin}/c`],
        labelled(new Uint8Array([1, 2, 3])),
        origin
      )
    ).toEqual([]);
  });

  it("stops at the server's picture count", async () => {
    const urls = Array.from(
      { length: MAX_PICTURES + 5 },
      (_, i) => `${origin}/p${i}`
    );
    const pictures = await collectPictures(
      urls,
      () => Promise.resolve(new Response(JPEG)),
      origin
    );
    expect(pictures).toHaveLength(MAX_PICTURES);
  });
});

describe('inboxRequest', () => {
  it('carries the source, the course folder and the read quiz', () => {
    const read: SchoologyRead = {
      quiz: { title: 'Unit 1', questions: [], images: [], warnings: ['w'] },
      imageUrls: [],
      unsupported: [3],
      settings: { attempts: 2 },
    };
    expect(
      inboxRequest(
        { kind: 'assessment', itemId: '4', sectionId: '9', title: 'Unit 1' },
        read,
        'Biology',
        [],
        `${origin}/course/9/assessments/4`
      )
    ).toEqual({
      source: {
        kind: 'assessment',
        itemId: '4',
        sectionId: '9',
        url: `${origin}/course/9/assessments/4`,
      },
      folderPath: ['Biology'],
      quiz: { title: 'Unit 1', questions: [], warnings: ['w'] },
      unsupported: [3],
      settings: { attempts: 2 },
      pictures: [],
    });
  });

  it('files a Resources bank under its own trail and keeps its collection', () => {
    const read: SchoologyRead = {
      quiz: { title: 'Bank', questions: [], images: [], warnings: [] },
      imageUrls: [],
      unsupported: [],
      settings: {},
      folderPath: [
        'MCAs',
        ' ',
        'x'.repeat(250),
        ...Array<string>(12).fill('Deep'),
      ],
    };
    const request = inboxRequest(
      {
        kind: 'questionBank',
        bank: 'classic',
        itemId: '55',
        collectionId: '7',
        title: 'Bank',
      },
      read,
      null,
      [],
      `${origin}/resources/my/7?f=55`
    );
    expect(request.source).toEqual({
      kind: 'questionBank',
      itemId: '55',
      collectionId: '7',
      url: `${origin}/resources/my/7?f=55`,
    });
    expect(request.folderPath).toHaveLength(10);
    expect(request.folderPath[0]).toBe('MCAs');
    expect(request.folderPath[1]).toHaveLength(200);
  });
});

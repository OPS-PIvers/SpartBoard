import { test, expect, type Page } from '@playwright/test';

// Copy image must give the whole piece, never a blank or cropped PNG, for every gallery tile and canvas piece.

interface Shot {
  imgW: number;
  imgH: number;
  /** Drawn pixels: left, top, right, bottom, or null when the PNG is empty. */
  ink: [number, number, number, number] | null;
  /** Everything the piece draws, in its own unscaled pixels. */
  need: { w: number; h: number };
}

const stubClipboard = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied?: Blob | null };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: ClipboardItem[]) => {
          w.__copied = await items[0].getType('image/png');
        },
      },
    });
  });
};

/** Runs the copy, then measures the PNG against everything the element draws. */
const copyAndMeasure = async (
  page: Page,
  click: () => Promise<void>,
  elementSelector: string
): Promise<Shot> => {
  await page.evaluate(() => {
    (window as unknown as { __copied?: Blob | null }).__copied = null;
  });
  await click();
  await page.waitForFunction(
    () => !!(window as unknown as { __copied?: Blob | null }).__copied,
    null,
    { timeout: 10000 }
  );
  return page.evaluate(async (sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) throw new Error(`No element for ${sel}`);
    const box = el.getBoundingClientRect();
    const sx = box.width / el.offsetWidth || 1;
    const sy = box.height / el.offsetHeight || 1;
    let right = el.offsetWidth;
    let bottom = el.offsetHeight;
    let left = 0;
    let top = 0;
    for (const node of Array.from(el.querySelectorAll('*'))) {
      const cs = getComputedStyle(node);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const r = node.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      left = Math.min(left, (r.left - box.left) / sx);
      top = Math.min(top, (r.top - box.top) / sy);
      right = Math.max(right, (r.right - box.left) / sx);
      bottom = Math.max(bottom, (r.bottom - box.top) / sy);
    }
    const blob = (window as unknown as { __copied: Blob }).__copied;
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    const g = c.getContext('2d');
    if (!g) throw new Error('No 2D canvas');
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++)
        if (d[(y * c.width + x) * 4 + 3] > 8) {
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
    return {
      imgW: c.width,
      imgH: c.height,
      ink:
        x1 < 0 ? null : ([x0, y0, x1, y1] as [number, number, number, number]),
      need: { w: right - left, h: bottom - top },
    };
  }, elementSelector);
};

const expectWhole = (label: string, shot: Shot): void => {
  expect(shot.ink, `${label}: the PNG is blank`).not.toBeNull();
  // Pieces copy at 4x; every one is far below the 4000px cap.
  const ratio = 4;
  expect(
    shot.imgW / ratio,
    `${label}: the PNG is narrower than the piece`
  ).toBeGreaterThanOrEqual(Math.floor(shot.need.w));
  expect(
    shot.imgH / ratio,
    `${label}: the PNG is shorter than the piece`
  ).toBeGreaterThanOrEqual(Math.floor(shot.need.h));
};

// A format-row control may sit in the More menu on narrower screens.
const formatControl = async (page: Page, anchor: string) => {
  const shown = page.locator(`[data-tour="${anchor}"]:visible`);
  await expect(page.locator(`[data-tour="${anchor}"]`).first()).toBeAttached();
  if (!(await shown.count())) {
    const more = page.locator('[data-tour="playground.format-more"]');
    if ((await more.getAttribute('aria-expanded')) !== 'true')
      await more.click();
  }
  await expect(shown.first()).toBeVisible();
  return shown.first();
};

const openEditor = async (page: Page): Promise<string[]> => {
  await stubClipboard(page);
  await page.goto('/playground-editor-dev');
  await page.addStyleTag({
    content:
      '*, *::before, *::after { transition: none !important; animation: none !important; }',
  });
  const rail = page.locator('[data-tour="playground.add-category"]');
  await expect(rail.first()).toBeVisible();
  const ids = await rail.evaluateAll((els) =>
    els.map((e) => e.getAttribute('data-tour-field') ?? '')
  );
  return ids.filter((id) => id !== 'layers' && id !== 'mine');
};

const tilesIn = async (page: Page, category: string): Promise<string[]> => {
  await page
    .locator(
      `[data-tour="playground.add-category"][data-tour-field="${category}"]`
    )
    .click();
  const tiles = page.locator('[data-tour="playground.add-piece"]');
  await expect(tiles.first()).toBeVisible();
  return tiles.evaluateAll((els) =>
    els.map((e) => e.getAttribute('data-tour-field') ?? '')
  );
};

test.describe('Playground Copy image', () => {
  test.describe.configure({ timeout: 240000 });

  test('every gallery tile copies the whole piece', async ({ page }) => {
    const categories = await openEditor(page);
    expect(categories.length).toBeGreaterThan(5);
    let checked = 0;
    for (const category of categories) {
      for (const id of await tilesIn(page, category)) {
        const tile = `[data-tour="playground.add-piece"][data-tour-field="${id}"]`;
        const shot = await copyAndMeasure(
          page,
          () =>
            page
              .locator(
                `[data-tour="playground.copy-image"][data-tour-field="${id}"]`
              )
              .click(),
          `${tile} [aria-hidden] > div > *`
        );
        expectWhole(`${category} / ${id}`, shot);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  test('every piece on the canvas copies whole', async ({ page }) => {
    const categories = await openEditor(page);
    for (const category of categories) {
      for (const id of await tilesIn(page, category)) {
        const before = await page
          .locator('[data-frame-body] [data-piece-id]')
          .evaluateAll((els) =>
            els.map((e) => e.getAttribute('data-piece-id'))
          );
        await page
          .locator(
            `[data-tour="playground.add-piece"][data-tour-field="${id}"]`
          )
          .click();
        const added = await page.waitForFunction(
          (known) =>
            Array.from(
              document.querySelectorAll('[data-frame-body] [data-piece-id]')
            )
              .map((e) => e.getAttribute('data-piece-id'))
              .find((p) => p && !known.includes(p)) ?? null,
          before
        );
        const pieceId = (await added.jsonValue()) as string;
        const copy = await formatControl(page, 'playground.piece-copy-image');
        const shot = await copyAndMeasure(
          page,
          () => copy.click(),
          `[data-frame-body] [data-piece-id="${pieceId}"]`
        );
        expectWhole(`canvas ${category} / ${id}`, shot);
        await (await formatControl(page, 'playground.piece-delete')).click();
      }
    }
  });
});

// Renders each Playground widget Frame packed, then unpacked, and pixel-diffs the two pictures.
// Usage: node scripts/playground/unpack-diff.mjs [--base http://localhost:56320] [--only quiz,poll] [--out dir] [--views] [--click 'Full scale']
// Serve the app with VITE_AUTH_BYPASS=true (the vite-verify launch config); exits 1 when any picture differs by more than --max percent.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const base = arg('base', 'http://localhost:56320');
const out = arg('out', 'unpack-diff');
const only = arg('only', '')?.split(',').filter(Boolean) ?? [];
const withViews = args.includes('--views');
const click = arg('click', '');
const maxPercent = Number(arg('max', '0.5'));
// --shard 1/2 runs every second case, so two browsers can split the list.
const [shardAt, shardOf] = arg('shard', '1/1').split('/').map(Number);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}
);
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
page.setDefaultTimeout(30000);

// The widget list and views come from the app's own config, read in the page.
await page.goto(`${base}/playground-editor-dev`);
const catalog = await page.evaluate(async () => {
  const defaults = await import('/config/widgetDefaults.ts');
  const views = await import('/components/playground/workingWidget/widgetViews.ts');
  return Object.keys(defaults.WIDGET_DEFAULTS).map((type) => ({
    type,
    views: (views.WIDGET_VIEWS[type] ?? []).map((v) => v.id),
  }));
});

// --only takes widget types (quiz) or single views (quiz--results).
const cases = catalog
  .flatMap((c) => [
    { type: c.type, view: null },
    ...c.views.map((v) => ({ type: c.type, view: v })),
  ])
  .filter((c) => {
    const id = c.view ? `${c.type}--${c.view}` : c.type;
    if (only.length) return only.includes(id) || (only.includes(c.type) && (!c.view || withViews));
    return !c.view || withViews;
  })
  .filter((_, i) => i % shardOf === shardAt - 1);

// Fraction of pixels (inside a 4px inset) whose colour moved more than a small tolerance.
const diff = (a, b, name) =>
  page.evaluate(
    async ({ a, b, name }) => {
      const load = (src) =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = `data:image/png;base64,${src}`;
        });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      const w = Math.min(ia.width, ib.width);
      const h = Math.min(ia.height, ib.height);
      const read = (img) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const x = c.getContext('2d');
        x.drawImage(img, 0, 0);
        return x.getImageData(0, 0, w, h).data;
      };
      const da = read(ia);
      const db = read(ib);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const cx = c.getContext('2d');
      cx.drawImage(ia, 0, 0);
      cx.fillStyle = 'rgba(255,255,255,0.75)';
      cx.fillRect(0, 0, w, h);
      const marks = cx.getImageData(0, 0, w, h);
      let bad = 0;
      let total = 0;
      const inset = 4;
      for (let y = inset; y < h - inset; y++) {
        for (let x = inset; x < w - inset; x++) {
          const i = (y * w + x) * 4;
          total++;
          const d =
            Math.abs(da[i] - db[i]) +
            Math.abs(da[i + 1] - db[i + 1]) +
            Math.abs(da[i + 2] - db[i + 2]);
          if (d > 60) {
            bad++;
            marks.data[i] = 255;
            marks.data[i + 1] = 0;
            marks.data[i + 2] = 0;
            marks.data[i + 3] = 255;
          }
        }
      }
      cx.putImageData(marks, 0, 0);
      return {
        name,
        ratio: bad / total,
        sizeMatch: ia.width === ib.width && ia.height === ib.height,
        map: c.toDataURL('image/png').split(',')[1],
      };
    },
    { a, b, name }
  );

const results = [];
for (const c of cases) {
  const name = (c.view ? `${c.type}--${c.view}` : c.type) + (click ? `--${click.replace(/\W+/g, '-').toLowerCase()}` : '');
  try {
    const q = new URLSearchParams({ widget: c.type });
    if (c.view) q.set('view', c.view);
    await page.goto(`${base}/playground-editor-dev?${q}`);
    const body = page.locator('[data-frame-body]').first();
    await body.waitFor();
    // The widget's iframe is loaded and its scene is ready.
    const ready = await page.waitForFunction(() => {
      const f = document.querySelector('[data-frame-body] iframe');
      // A widget the Playground can't run (a sticker) shows a notice instead.
      const d = f?.contentDocument;
      if (/can.t run in the Playground/.test(d?.body?.textContent ?? '')) return 'skip';
      const host = d?.querySelector('[data-playground-widget-root]');
      if (!host) return false;
      const v = host.getAttribute('data-playground-view');
      return !v || v === 'widget' || !!host.querySelector('[data-playground-scene-ready]');
    });
    if ((await ready.jsonValue()) === 'skip') {
      console.log(`  skip   ${name} (not in the Playground)`);
      continue;
    }
    await page.waitForTimeout(1500);
    if (click) {
      // A button inside the widget, such as a tab, pressed before the packed picture.
      await page.evaluate((label) => {
        const doc = document.querySelector('[data-frame-body] iframe').contentDocument;
        const hit = [...doc.querySelectorAll('button, [role="tab"]')].find(
          (b) => b.textContent.trim() === label
        );
        hit?.click();
      }, click);
    }
    await page.waitForTimeout(1500);
    // The Playground's own passing notices ("Saving is off") are not part of the widget.
    await page.evaluate(() => {
      const doc = document.querySelector('[data-frame-body] iframe').contentDocument;
      for (const t of doc.querySelectorAll('[data-toast-stack]')) t.style.visibility = 'hidden';
    });
    // Keep the pointer and focus off the Frame.
    await page.mouse.move(2, 2);
    const packed = (await body.screenshot({ animations: 'disabled' })).toString('base64');
    await page.locator('[data-frame-pack] button', { hasText: 'Unpacked' }).first().click();
    await page.waitForFunction(
      () => !document.querySelector('[data-frame-body] iframe') &&
        document.querySelector('[data-frame-body] [data-piece-id]')
    );
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
    const unpacked = (await body.screenshot({ animations: 'disabled' })).toString('base64');
    const r = await diff(packed, unpacked, name);
    writeFileSync(join(out, `${name}-packed.png`), Buffer.from(packed, 'base64'));
    writeFileSync(join(out, `${name}-unpacked.png`), Buffer.from(unpacked, 'base64'));
    writeFileSync(join(out, `${name}-diff.png`), Buffer.from(r.map, 'base64'));
    results.push({ name, ratio: r.ratio, sizeMatch: r.sizeMatch });
    console.log(`${(r.ratio * 100).toFixed(2).padStart(6)}%  ${name}`);
  } catch (err) {
    results.push({ name, error: String(err).split('\n')[0] });
    console.log(`  error  ${name}: ${String(err).split('\n')[0]}`);
  }
}
writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
const off = results.filter((r) => r.error || r.ratio * 100 > maxPercent);
console.log(`\n${results.length - off.length} of ${results.length} within ${maxPercent}%`);
for (const r of off) console.log(`  off: ${r.name} ${r.error ?? `${(r.ratio * 100).toFixed(2)}%`}`);
process.exitCode = off.length ? 1 : 0;

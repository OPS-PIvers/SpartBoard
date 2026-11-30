// Runs Fix on site and Record from here through the real extension with no side panel: the Page bar, the clicks, back to the editor tab.
// Usage: node scripts/build.ts --bench && node scripts/bench/fixBarCheck.ts
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';
import { LAUNCHER, SITE, startServers } from './server.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.join(HERE, '../../dist/bench');
const OUT = process.env.SB_SHOTS ?? path.join(HERE, 'results');
const TARGET = `${SITE}/basic.html`;

const servers = await startServers();
const ctx = await chromium.launchPersistentContext(
  path.join(os.tmpdir(), `sb-fixbar-${Date.now()}`),
  {
    headless: true,
    channel: 'chromium',
    ...(process.env.SB_BENCH_CHROMIUM
      ? { executablePath: process.env.SB_BENCH_CHROMIUM }
      : {}),
    viewport: { width: 1366, height: 768 },
    ignoreHTTPSErrors: true,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--ignore-certificate-errors',
    ],
  }
);
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
const extId = new URL(sw.url()).host;
const editor = await ctx.newPage();
await editor.goto(LAUNCHER);

// The page plays the editor: attach, then ask for a fix on the site.
await editor.evaluate(
  ([id, url]) => {
    const w = window as unknown as { got: unknown[] };
    w.got = [];
    const port = chrome.runtime.connect(id, { name: 'web-tour-recorder' });
    port.onMessage.addListener((m: unknown) => {
      w.got.push(m);
      const msg = m as { type: string };
      if (msg.type === 'recorder/attached')
        port.postMessage({
          type: 'recorder/fix',
          setId: 'set-1',
          stepId: 'step-12',
          url,
          n: 12,
          retake: false,
        });
    });
    port.postMessage({ type: 'recorder/hello', setId: 'set-1', protocol: 17 });
    port.postMessage({
      type: 'recorder/attach',
      setId: 'set-1',
      title: 'Post materials to a course',
    });
  },
  [extId, TARGET] as const
);

const site: Page = await ctx.waitForEvent('page');
await site.waitForLoadState('domcontentloaded');
await site.waitForTimeout(1200);
console.log(
  'site tab:',
  site.url(),
  'in front:',
  await site.evaluate(() => document.visibilityState)
);
await site.screenshot({ path: path.join(OUT, 'fixbar-1-ready.png') });

// A click before Pick the control is not taken as the fix.
const first = site.locator('button, a').first();
const box = await first.boundingBox();
console.log('control:', await first.innerText(), box);

// The bar sits in a closed shadow root at the top centre; its buttons are found by position.
const press = async (label: string, x: number, y: number) => {
  await site.mouse.click(x, y);
  await site.waitForTimeout(700);
  console.log('pressed', label);
};
// Pick the control: left of Cancel, at the bar's right end.
const barShot = await site.screenshot({
  clip: { x: 300, y: 0, width: 766, height: 80 },
});
void barShot;
await press('Pick the control', Number(process.env.PICK_X ?? 823), 728);
await site.screenshot({ path: path.join(OUT, 'fixbar-2-armed.png') });
if (box) await site.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await editor.waitForFunction(
  () =>
    (window as unknown as { got: { type: string }[] }).got.some(
      (m) => m.type === 'recorder/repicked' || m.type === 'recorder/fix-ended'
    ),
  undefined,
  { timeout: 15000 }
);
const got = await editor.evaluate(() =>
  (window as unknown as { got: Record<string, unknown>[] }).got.map((m) => {
    const step = m.step as
      | {
          id: string;
          locator: unknown;
          picture?: {
            dataUrl: string;
            w: number;
            h: number;
            original?: unknown;
          };
        }
      | undefined;
    return step
      ? {
          type: m.type,
          id: step.id,
          locator: step.locator,
          picture: step.picture
            ? {
                w: step.picture.w,
                h: step.picture.h,
                chars: step.picture.dataUrl.length,
                original: !!step.picture.original,
              }
            : null,
        }
      : m;
  })
);
console.log(JSON.stringify(got, null, 1));
await site.waitForTimeout(500);
console.log(
  'editor in front:',
  await editor.evaluate(() => document.visibilityState)
);
console.log(
  'site tab now:',
  await site.evaluate(() => document.visibilityState)
);
await site.bringToFront();
await site.screenshot({ path: path.join(OUT, 'fixbar-3-done.png') });

// Record from here: the same tab, Start recording, two clicks, Done.
await editor.bringToFront();
await editor.evaluate(
  ([id, url]) => {
    const w = window as unknown as { got: unknown[] };
    w.got = [];
    const port = chrome.runtime.connect(id, { name: 'web-tour-recorder' });
    port.onMessage.addListener((m: unknown) => {
      w.got.push(m);
      if ((m as { type: string }).type === 'recorder/attached')
        port.postMessage({
          type: 'recorder/record',
          setId: 'set-1',
          url,
          n: 12,
        });
      const step = (m as { step?: { id: string } }).step;
      if (step)
        port.postMessage({
          type: 'recorder/ack',
          setId: 'set-1',
          stepId: step.id,
        });
    });
    port.postMessage({ type: 'recorder/hello', setId: 'set-1', protocol: 18 });
    port.postMessage({
      type: 'recorder/attach',
      setId: 'set-1',
      title: 'Post materials to a course',
    });
  },
  [extId, TARGET] as const
);
await site.waitForTimeout(1500);
console.log('pages open:', ctx.pages().length, '(the site tab is reused)');
await site.screenshot({ path: path.join(OUT, 'fixbar-4-record-ready.png') });
await press('Start recording', Number(process.env.START_X ?? 823), 728);
const buttons = site.locator('header button');
for (const i of [1, 2]) {
  const b = await buttons.nth(i).boundingBox();
  if (b) await site.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await site.waitForTimeout(1500);
}
await site.screenshot({ path: path.join(OUT, 'fixbar-5-recording.png') });
await press('Done', Number(process.env.DONE_X ?? 852), 728);
await editor.waitForFunction(
  () =>
    (window as unknown as { got: { type: string }[] }).got.some(
      (m) => m.type === 'recorder/record-ended'
    ),
  undefined,
  { timeout: 15000 }
);
console.log(
  JSON.stringify(
    await editor.evaluate(() =>
      (window as unknown as { got: Record<string, unknown>[] }).got.map((m) => {
        const step = m.step as
          { locator: { name?: string }; picture?: unknown } | undefined;
        return step
          ? { type: m.type, name: step.locator.name, picture: !!step.picture }
          : m;
      })
    )
  )
);
await ctx.close();
await servers();

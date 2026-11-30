// Resume through the real extension: fixes step 2 after playing up to it, then asks for step 3 and shows the run carrying on in the same page without reloading it.
// Usage: node scripts/build.ts --bench && node scripts/bench/resumeCheck.ts
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { LAUNCHER, SITE, startServers } from './server.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.join(HERE, '../../dist/bench');
const OUT = process.env.SB_SHOTS ?? path.join(HERE, 'results');
const PAGE = `${SITE}/basic.html`;

const step = (id: string, role: string, name: string) => ({
  id,
  label: name,
  text: '',
  web: { urlPattern: PAGE, action: 'click', locator: { role, name } },
});

const closeServers = await startServers();
const ctx = await chromium.launchPersistentContext(
  path.join(os.tmpdir(), `sb-resume-${Date.now()}`),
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

const opened = ctx.waitForEvent('page', { timeout: 10000 });
await editor.evaluate(
  ([id, msg]) => {
    const w = window as unknown as { got: unknown[] };
    w.got = [];
    // The editor holds its recorder link open during a check, so a fix from the site can land.
    const rec = chrome.runtime.connect(id, { name: 'web-tour-recorder' });
    rec.onMessage.addListener((m: unknown) => {
      w.got.push(m);
      const stepId = (m as { step?: { id: string } }).step?.id;
      if (stepId)
        rec.postMessage({ type: 'recorder/ack', setId: 'set-play', stepId });
    });
    rec.postMessage({
      type: 'recorder/hello',
      setId: 'set-play',
      protocol: 20,
    });
    rec.postMessage({
      type: 'recorder/attach',
      setId: 'set-play',
      title: 'Create an assignment',
    });
    // Fix on site for step 2: the bar waits for the run that plays up to it.
    rec.postMessage({
      type: 'recorder/fix',
      setId: 'set-play',
      stepId: 'b',
      url: msg.startUrl,
      n: 2,
      retake: false,
      play: true,
    });
    const watch = chrome.runtime.connect(id, { name: 'web-tour' });
    watch.onMessage.addListener((m: unknown) => w.got.push(m));
    watch.postMessage({
      type: 'web-tour/watch',
      setId: 'set-play',
      protocol: 20,
    });
    return chrome.runtime.sendMessage<unknown, unknown>(id, msg);
  },
  [
    extId,
    {
      type: 'web-tour/check',
      startUrl: PAGE,
      stepIndex: 0,
      runId: 'run-1',
      tour: {
        setId: 'set-play',
        version: 1,
        title: 'Create an assignment',
        steps: [
          step('a', 'button', '+ Create'),
          step('b', 'menuitem', 'Assignment'),
          step('c', 'button', 'Assign'),
        ],
        press: { a: '', b: '' },
        stopAt: 1,
      },
    },
  ] as const
);
const site = await opened;
await site.waitForURL(PAGE, { timeout: 10000 });
await site.waitForTimeout(Number(process.env.WAIT_MS ?? 3000));
await site.screenshot({ path: path.join(OUT, 'resume-1-arrived.png') });
// The bar sits in a closed shadow root, so Pick the control is pressed by position.
{
  const [x, y] = (process.env.PICK_XY ?? '772,724').split(',').map(Number);
  await site.mouse.click(x, y);
  await site.waitForTimeout(1200);
  await site.screenshot({ path: path.join(OUT, 'resume-2-picking.png') });
  const item = await site
    .getByRole('menuitem', { name: 'Assignment', exact: true })
    .boundingBox();
  if (item)
    await site.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
  await site.waitForTimeout(2500);
}
// The pick was a real click on step 2, so the form is open and the site is ready for step 3.
await site.evaluate(() => {
  (window as unknown as { stillHere: boolean }).stillHere = true;
});
await editor.evaluate(
  ([id, url, steps]) => {
    const w = window as unknown as { rec?: chrome.runtime.Port };
    const rec = chrome.runtime.connect(id, { name: 'web-tour-recorder' });
    w.rec = rec;
    rec.onMessage.addListener((m: unknown) => {
      (window as unknown as { got: unknown[] }).got.push(m);
      if ((m as { type: string }).type !== 'recorder/attached') return;
      rec.postMessage({
        type: 'recorder/fix',
        setId: 'set-play',
        stepId: 'c',
        url,
        n: 3,
        retake: false,
        play: true,
      });
      void chrome.runtime.sendMessage<unknown, unknown>(id, {
        type: 'web-tour/check',
        startUrl: url,
        // Resume: start at step 3, where the editor knows the site to be.
        stepIndex: 2,
        runId: 'run-2',
        tour: {
          setId: 'set-play',
          version: 1,
          title: 'Create an assignment',
          steps,
          press: { a: '', b: '' },
          stopAt: 2,
          resume: true,
        },
      });
    });
    rec.postMessage({
      type: 'recorder/hello',
      setId: 'set-play',
      protocol: 22,
    });
    rec.postMessage({
      type: 'recorder/attach',
      setId: 'set-play',
      title: 'Create an assignment',
    });
  },
  [
    extId,
    PAGE,
    [
      step('a', 'button', '+ Create'),
      step('b', 'menuitem', 'Assignment'),
      step('c', 'button', 'Assign'),
    ],
  ] as const
);
await site.waitForTimeout(3000);
await site.screenshot({ path: path.join(OUT, 'resume-3-resumed.png') });
console.log(
  'after resume:',
  JSON.stringify(
    await site.evaluate(() => ({
      samePage:
        (window as unknown as { stillHere?: boolean }).stillHere === true,
      formOpen: !document.querySelector<HTMLElement>('#form')?.hidden,
      assigned: !document.querySelector<HTMLElement>('#toast')?.hidden,
    }))
  ),
  'tabs:',
  ctx.pages().length
);
console.log(
  JSON.stringify(
    await editor.evaluate(() =>
      (
        window as unknown as {
          got: {
            type: string;
            stepId?: string;
            result?: string;
            step?: {
              id: string;
              locator: { name?: string };
              picture?: unknown;
            };
          }[];
        }
      ).got.map((m) =>
        m.step
          ? {
              type: m.type,
              id: m.step.id,
              name: m.step.locator.name,
              picture: !!m.step.picture,
            }
          : m.stepId
            ? `${m.type} ${m.stepId}=${m.result ?? ''}`
            : m.type
      )
    )
  )
);
await ctx.close();
await closeServers();

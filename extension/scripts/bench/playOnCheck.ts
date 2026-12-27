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
  path.join(os.tmpdir(), `sb-playon-${Date.now()}`),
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
    const rec = chrome.runtime.connect(id, { name: 'web-tour-recorder' });
    rec.onMessage.addListener((m: unknown) => {
      w.got.push(m);
      const stepId = (m as { step?: { id: string } }).step?.id;
      if (stepId)
        rec.postMessage({ type: 'recorder/ack', setId: 'set-on', stepId });
    });
    rec.postMessage({
      type: 'recorder/hello',
      setId: 'set-on',
      protocol: 22,
    });
    rec.postMessage({
      type: 'recorder/attach',
      setId: 'set-on',
      title: 'Create an assignment',
    });
    rec.postMessage({
      type: 'recorder/fix',
      setId: 'set-on',
      stepId: 'c',
      url: msg.startUrl,
      n: 3,
      retake: false,
      play: true,
    });
    const watch = chrome.runtime.connect(id, { name: 'web-tour' });
    watch.onMessage.addListener((m: unknown) => w.got.push(m));
    watch.postMessage({
      type: 'web-tour/watch',
      setId: 'set-on',
      protocol: 22,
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
        setId: 'set-on',
        version: 1,
        title: 'Create an assignment',
        steps: [
          step('a', 'button', '+ Create'),
          step('b', 'menuitem', 'Homework task'),
          step('c', 'button', 'Assign'),
        ],
        press: { a: '', b: '', c: '' },
        stopAt: 2,
      },
    },
  ] as const
);
const site = await opened;
await site.waitForURL(PAGE, { timeout: 10000 });
await site.waitForTimeout(Number(process.env.WAIT_MS ?? 9000));
await site.screenshot({ path: path.join(OUT, 'playon-1-stopped.png') });
{
  const [x, y] = (process.env.PICK_XY ?? '750,90').split(',').map(Number);
  await site.mouse.click(x, y);
  await site.waitForTimeout(1200);
  const item = await site
    .getByRole('menuitem', { name: 'Assignment', exact: true })
    .boundingBox();
  if (item)
    await site.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
  await site.waitForTimeout(3000);
}
await site.screenshot({ path: path.join(OUT, 'playon-2-arrived.png') });
console.log(
  'after the pick:',
  JSON.stringify(
    await site.evaluate(() => ({
      formOpen: !document.querySelector<HTMLElement>('#form')?.hidden,
      assigned: !document.querySelector<HTMLElement>('#toast')?.hidden,
    }))
  )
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

// Runs an author's check through the real extension: it presses the steps it was told to, opens a menu to reach the next one, and stops on the step left to the author.
// Usage: node scripts/build.ts --bench && node scripts/bench/autoCheckCheck.ts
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
const tour = (press: Record<string, string> | null) => ({
  setId: 'set-auto',
  version: 1,
  title: 'Create an assignment',
  steps: [
    step('a', 'button', '+ Create'),
    step('b', 'menuitem', 'Assignment'),
    step('c', 'button', 'Assign'),
  ],
  ...(press ? { press } : {}),
});

const closeServers = await startServers();
const ctx = await chromium.launchPersistentContext(
  path.join(os.tmpdir(), `sb-autocheck-${Date.now()}`),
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
// Every page counts the presses it hears, and whether a person made them.
await ctx.addInitScript(() => {
  const w = window as unknown as { heard: string[] };
  w.heard = [];
  document.addEventListener(
    'click',
    (e) =>
      w.heard.push(
        `${(e.target as Element).textContent?.trim()}:${e.isTrusted ? 'person' : 'check'}`
      ),
    true
  );
});
const editor = await ctx.newPage();
await editor.goto(LAUNCHER);

const run = async (
  type: 'web-tour/check' | 'web-tour/start',
  press: Record<string, string> | null
) => {
  const opened = ctx.waitForEvent('page', { timeout: 10000 });
  const reply: unknown = await editor.evaluate(
    ([id, msg]) => {
      const w = window as unknown as { events: unknown[] };
      w.events = [];
      const port = chrome.runtime.connect(id, { name: 'web-tour' });
      port.onMessage.addListener((m: unknown) => w.events.push(m));
      port.postMessage({
        type: 'web-tour/watch',
        setId: 'set-auto',
        protocol: 19,
      });
      return chrome.runtime.sendMessage<unknown, unknown>(id, msg);
    },
    [
      extId,
      {
        type,
        startUrl: PAGE,
        stepIndex: 0,
        tour: tour(press),
        ...(type === 'web-tour/check' ? { runId: 'run-1' } : {}),
      },
    ] as const
  );
  const site = await opened;
  await site.waitForURL(PAGE, { timeout: 10000 });
  await site.waitForTimeout(6000);
  const state = await site.evaluate(() => ({
    heard: (window as unknown as { heard: string[] }).heard,
    formOpen: !document.querySelector<HTMLElement>('#form')?.hidden,
    assigned: !document.querySelector<HTMLElement>('#toast')?.hidden,
  }));
  const events = await editor.evaluate(() =>
    (
      window as unknown as {
        events: { type: string; stepId?: string; result?: string }[];
      }
    ).events
      .filter((e) => e.type.startsWith('web-tour/check'))
      .map(
        (e) =>
          `${e.type.replace('web-tour/', '')}${e.stepId ? ` ${e.stepId}=${e.result}` : ''}`
      )
  );
  return { reply, state, events, site };
};

const auto = await run('web-tour/check', { a: '', b: '' });
console.log(
  'check that runs itself:',
  JSON.stringify({ reply: auto.reply, ...auto.state, events: auto.events })
);
await auto.site.screenshot({ path: path.join(OUT, 'autocheck-stopped.png') });
await auto.site.close();

const learner = await run('web-tour/start', { a: '', b: '' });
console.log(
  'learner tour sent the same press list:',
  JSON.stringify({ reply: learner.reply, ...learner.state })
);
await learner.site.close();

await ctx.close();
await closeServers();

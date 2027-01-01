import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { LAUNCHER, SITE, startServers } from './server.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = process.env.SB_BENCH_EXT ?? path.join(HERE, '../../dist/bench');
const OUT = process.env.SB_SHOTS ?? path.join(HERE, 'results');
const PROFILE = path.join(os.tmpdir(), `sb-saved-${Date.now()}`);
const REPORTS = `${SITE}/slow/1`;
mkdirSync(OUT, { recursive: true });

const step = (id: string, page: string, role: string, name: string) => ({
  id,
  label: name,
  text: '',
  web: { urlPattern: page, action: 'click', locator: { role, name } },
});
const TOUR = {
  version: 1700,
  title: 'Find the attendance report',
  steps: [
    step('a', `${SITE}/basic.html`, 'button', 'Classwork'),
    step('b', REPORTS, 'button', 'Load this week'),
    step('c', REPORTS, 'button', 'Open attendance'),
    step('d', REPORTS, 'link', 'See the full report'),
    step('e', `${SITE}/slow/2`, 'button', 'Download'),
  ],
};

const listed = {
  id: 'set-saved',
  title: TOUR.title,
  host: 'localhost:8443',
  steps: TOUR.steps.length,
  version: TOUR.version,
};
const STUBS = `
const sent = [];
globalThis.sent = sent;
const replies = ${JSON.stringify({
  webToursListV1: { admin: false, tours: [listed] },
  webTourLoadV1: TOUR,
  webTourRunV1: { recorded: true },
})};
chrome.identity.getAuthToken = () => Promise.resolve({ token: 'bench' });
globalThis.fetch = (input, init) => {
  const name = String(input).split('/').at(-1);
  if (name === 'webTourRunV1') sent.push(JSON.parse(init.body).run);
  const reply = replies[name];
  return Promise.resolve(
    new Response(JSON.stringify(reply ?? {}), { status: reply ? 200 : 403 })
  );
};
const onMessage = chrome.runtime.onMessage;
const listen = onMessage.addListener.bind(onMessage);
onMessage.addListener = (fn) =>
  listen((message, sender, reply) => {
    const isPanel = sender.url?.endsWith('/sidepanel/index.html');
    return fn(message, isPanel ? { ...sender, tab: undefined } : sender, reply);
  });
`;
const COPY = `${PROFILE}-ext`;
cpSync(EXT, COPY, { recursive: true });
const worker = path.join(COPY, 'service-worker.js');
writeFileSync(worker, `${STUBS}${readFileSync(worker, 'utf8')}`);

async function launch(): Promise<{ ctx: BrowserContext; extId: string }> {
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: true,
    channel: 'chromium',
    ...(process.env.SB_BENCH_CHROMIUM
      ? { executablePath: process.env.SB_BENCH_CHROMIUM }
      : {}),
    viewport: { width: 1366, height: 768 },
    ignoreHTTPSErrors: true,
    args: [
      `--disable-extensions-except=${COPY}`,
      `--load-extension=${COPY}`,
      '--ignore-certificate-errors',
    ],
  });
  const sw =
    ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  return { ctx, extId: new URL(sw.url()).host };
}

const ask = (page: Page, extId: string, msg: object) =>
  page.evaluate(
    ([id, m]) => chrome.runtime.sendMessage<unknown, unknown>(id, m),
    [extId, msg] as const
  );

async function panel(ctx: BrowserContext, extId: string, tabUrl: string) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 380, height: 640 });
  await page.addInitScript((url) => {
    chrome.tabs.query = (() =>
      chrome.windows
        .getAll({ populate: true })
        .then((all) =>
          all.flatMap((w) => w.tabs ?? []).filter((t) => t.url === url)
        ));
  }, tabUrl);
  await page.goto(`chrome-extension://${extId}/sidepanel/index.html`);
  await page.getByText('Find the attendance report').first().waitFor();
  await page.waitForTimeout(600);
  return page;
}

const buttons = (page: Page) =>
  page
    .getByRole('button')
    .evaluateAll((all) =>
      all.map((b) => b.getAttribute('aria-label') ?? b.textContent)
    );

const closeServers = await startServers();
const first = await launch();
const page = await first.ctx.newPage();
await page.goto(LAUNCHER);
const watching = await panel(first.ctx, first.extId, LAUNCHER);
await watching.screenshot({ path: path.join(OUT, 'saved-1-no-position.png') });
console.log('no position:', await buttons(watching));
console.log(
  'saved before:',
  await ask(page, first.extId, { type: 'web-tour/saved', setId: 'set-saved' })
);
const opened = first.ctx.waitForEvent('page');
console.log(
  'an older page opens it:',
  await ask(page, first.extId, { type: 'web-tour/open', setId: 'set-saved' })
);
const site = await opened;
await site.goto(`${SITE}/basic.html`);
await site.waitForTimeout(1500);
await site.getByRole('button', { name: 'Classwork' }).click();
await site.waitForTimeout(500);
await site.goto(REPORTS);
for (const name of ['Load this week', 'Open attendance']) {
  await site.getByRole('button', { name }).click();
  await site.waitForTimeout(3500);
}
console.log('while it plays:', await buttons(watching));
if (!process.argv.includes('--crash')) {
  await site.close();
  await watching.waitForTimeout(800);
  console.log('after its tab closed:', await buttons(watching));
}
await first.ctx.close();

const second = await launch();
const page2 = await second.ctx.newPage();
await page2.goto(LAUNCHER);
console.log(
  'saved after Chrome restarted:',
  await ask(page2, second.extId, { type: 'web-tour/saved', setId: 'set-saved' })
);
const away = await panel(second.ctx, second.extId, LAUNCHER);
await away.screenshot({ path: path.join(OUT, 'saved-2-row.png') });
console.log('on another page:', await buttons(away));
await away.getByRole('button', { name: /^View steps/ }).click();
await away.waitForTimeout(600);
await away.screenshot({ path: path.join(OUT, 'saved-3-steps.png') });
console.log('in the steps:', await buttons(away));

const there = await second.ctx.newPage();
await there.goto(REPORTS);
await there.evaluate(() => {
  (window as unknown as { stillHere: boolean }).stillHere = true;
});
const onPage = await panel(second.ctx, second.extId, REPORTS);
await onPage.screenshot({ path: path.join(OUT, 'saved-4-on-its-page.png') });
console.log('on its page:', await buttons(onPage));
await onPage.getByRole('button', { name: /^Resume/ }).click();
await there.bringToFront();
await there.waitForTimeout(1500);
await there.screenshot({ path: path.join(OUT, 'saved-5-in-place.png') });
console.log(
  'same page kept:',
  await there.evaluate(
    () => (window as unknown as { stillHere?: boolean }).stillHere === true
  )
);
await there.close();
await page2.bringToFront();
await page2.waitForTimeout(800);
const again = second.ctx.waitForEvent('page');
console.log(
  'a newer page resumes it:',
  await ask(page2, second.extId, {
    type: 'web-tour/open',
    setId: 'set-saved',
    stepIndex: 3,
  })
);
const backedUp = await again;
await backedUp.waitForTimeout(2500);
await backedUp.goto(REPORTS);
await backedUp.waitForTimeout(2500);
await backedUp.screenshot({ path: path.join(OUT, 'saved-6-backed-up.png') });
const sent = await second.ctx
  .serviceWorkers()[0]
  .evaluate(() => (globalThis as unknown as { sent: object[] }).sent);
console.log('runs sent after the restart:', JSON.stringify(sent));
await second.ctx.close();
for (const dir of [PROFILE, COPY])
  rmSync(dir, { recursive: true, force: true });
await closeServers();

#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import {
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { installedChromiums } from './lib/findChromium.mjs';
import { emulatorEnv, forShell } from './withJava.mjs';

export const SIZES = {
  large: { width: 1920, height: 1080 },
  laptop: { width: 1366, height: 768 },
  small: { width: 1024, height: 640 },
  phone: { width: 390, height: 844 },
};
const USAGE = `pnpm shot [path] [options]

Opens the app on a private local server (mock admin, no real backend) and saves a screenshot per size.

  path                  page to open, default / (also /library, /quiz-dev and other pages)
  --widget <id>         add this widget from the Dock first (clock, quiz, time-tool; repeatable)
  --settings            open that widget's settings
  --click <name>        click a button, tab, link or menu item by its name (repeatable, in order)
  --flag <id>=on|off    turn a preview feature on or off (repeatable)
  --sizes <list>        ${Object.keys(SIZES).join(',')} or WIDTHxHEIGHT, default laptop
  --wait <css or text>  wait for this before the picture
  --steps <file.mjs>    default export (page, { shoot, size }) => {} runs before the picture
  --reload              reload before the picture, to prove something was saved (use with --saves)
  --saves               run against local Firebase emulators, so boards and quizzes save and reload
  --out <folder>        default .claude/verify-runs/<time>-shot
  --stop                stop this checkout's local servers

The server stays up, so the next shot takes a few seconds.`;

const MANY = {
  type: /** @type {const} */ ('string'),
  multiple: true,
  default: /** @type {string[]} */ ([]),
};
const FLAG = { type: /** @type {const} */ ('boolean'), default: false };

export function parseShotArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      widget: MANY,
      click: MANY,
      flag: MANY,
      sizes: { type: 'string', default: 'laptop' },
      wait: { type: 'string' },
      steps: { type: 'string' },
      out: { type: 'string' },
      settings: FLAG,
      reload: FLAG,
      saves: FLAG,
      stop: FLAG,
      help: FLAG,
    },
  });
  const flags = Object.fromEntries(
    values.flag.map((entry) => {
      const match = /^([\w-]+)=(on|off)$/.exec(entry);
      if (!match) throw new Error(`--flag ${entry}: expected <id>=on or =off`);
      return [match[1], match[2] === 'on'];
    })
  );
  const sizes = values.sizes.split(',').map((name) => {
    const custom = /^(\d+)x(\d+)$/.exec(name);
    if (custom)
      return { name, width: Number(custom[1]), height: Number(custom[2]) };
    if (!Object.hasOwn(SIZES, name))
      throw new Error(`--sizes ${name}: use ${Object.keys(SIZES)} or 800x600`);
    return { name, ...SIZES[name] };
  });
  if (values.settings && !values.widget.length)
    throw new Error('--settings needs --widget');
  return { ...values, flags, sizes, path: positionals[0] ?? '/' };
}

const EXPECTED_ERRORS =
  /Failed to load resource|api-key-not-valid|client is offline|FirebaseError: internal|Drive access expired|net::ERR_|cloudfunctions\.net/;
export const isRealError = (text) => !EXPECTED_ERRORS.test(text);

const RUNS = resolve('.claude/verify-runs');
const stateFile = (mode) => join(RUNS, `server-${mode}.json`);
const readState = (mode) => {
  try {
    return JSON.parse(readFileSync(stateFile(mode), 'utf8'));
  } catch {
    return null;
  }
};
const servesTheApp = async (port) => {
  try {
    const res = await fetch(`http://localhost:${port}/`, {
      signal: AbortSignal.timeout(20000),
    });
    return (await res.text()).includes('<title>SpartBoard');
  } catch {
    return false;
  }
};
const isRunning = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const commandLine = (pid) => {
  try {
    return process.platform === 'win32'
      ? execFileSync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`,
          ],
          { encoding: 'utf8' }
        )
      : execFileSync('ps', ['-o', 'args=', '-p', String(Number(pid))], {
          encoding: 'utf8',
        });
  } catch {
    return '';
  }
};
/** A saved pid can belong to another program by now; ours carries its own port on the command line. */
const isOurs = ({ pid, port }) =>
  isRunning(pid) && commandLine(pid).includes(`--port ${port}`);

function stop(mode) {
  const state = readState(mode);
  if (!state) return false;
  const ours = isOurs(state);
  if (ours && process.platform === 'win32')
    execFileSync('taskkill', ['/pid', String(state.pid), '/T', '/F']);
  else if (ours) process.kill(-state.pid);
  rmSync(stateFile(mode), { force: true });
  return ours;
}

const freePort = () =>
  new Promise((done, fail) => {
    const server = createServer();
    server.on('error', fail);
    server.listen(0, 'localhost', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

const LAUNCH = {
  isolated: () => {
    const { configurations } = JSON.parse(
      readFileSync('.claude/launch.json', 'utf8')
    );
    return {
      env: configurations.find((c) => c.name === 'vite-verify').env,
      command: (vite) => ['pnpm', ['exec', 'vite', ...vite]],
    };
  },
  saves: () => ({
    env: {
      VITE_AUTH_BYPASS: 'true',
      VITE_FIREBASE_EMULATORS: 'true',
      VITE_FIREBASE_API_KEY: 'demo-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'demo-spartboard-e2e.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'demo-spartboard-e2e',
      VITE_FIREBASE_STORAGE_BUCKET: 'demo-spartboard-e2e.appspot.com',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '0',
      VITE_FIREBASE_APP_ID: 'demo',
      VITE_GOOGLE_CLIENT_ID: 'dummy',
    },
    command: (vite) => [
      'pnpm',
      [
        'exec',
        'firebase',
        'emulators:exec',
        '--only',
        'auth,firestore',
        '--project',
        'demo-spartboard-e2e',
        '-c',
        'tests/e2e-emulator/firebase.json',
        `pnpm exec vite ${vite.join(' ')}`,
      ],
    ],
  }),
};

async function serve(mode) {
  const state = readState(mode);
  const stale = process.cwd().includes(join('.claude', 'worktrees'));
  if (state && isOurs(state) && !stale && (await servesTheApp(state.port)))
    return state.port;
  stop(mode);
  mkdirSync(RUNS, { recursive: true });
  const port = await freePort();
  const log = join(RUNS, `server-${mode}.log`);
  const { env, command } = LAUNCH[mode]();
  const [cmd, args] = command([
    '--port',
    String(port),
    '--strictPort',
    '--bypass-lock',
  ]);
  const child = spawn(
    cmd,
    args.map((arg) => forShell(arg)),
    {
      detached: true,
      stdio: ['ignore', openSync(log, 'w'), openSync(log, 'a')],
      env: { ...(mode === 'saves' ? emulatorEnv() : process.env), ...env },
      shell: process.platform === 'win32',
    }
  );
  child.unref();
  writeFileSync(stateFile(mode), JSON.stringify({ pid: child.pid, port }));
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (await servesTheApp(port)) return port;
    if (!isRunning(child.pid)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`The local server didn't start. See ${log}`);
}

const clippedLabels = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('button, [role=tab], label, h1, h2, h3')]
      .filter(
        (el) =>
          el.clientWidth > 0 &&
          el.scrollWidth > el.clientWidth + 1 &&
          getComputedStyle(el).overflowX !== 'visible' &&
          el.textContent.trim()
      )
      .slice(0, 8)
      .map((el) => el.textContent.trim().slice(0, 60))
  );

const LOCAL_ONLY_TOASTS = [
  'Welcome! Board created',
  'Google Drive connection expired',
];
const dismissLocalToasts = (page) =>
  page.evaluate((texts) => {
    for (const toast of document.querySelectorAll('[data-toast]'))
      if (texts.some((text) => toast.textContent.includes(text)))
        [...toast.querySelectorAll('button')].at(-1)?.click();
  }, LOCAL_ONLY_TOASTS);

const SAVED_BOARDS =
  'http://127.0.0.1:8080/v1/projects/demo-spartboard-e2e/databases/(default)/documents:runQuery';

async function savedBoards() {
  const response = await fetch(SAVED_BOARDS, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'dashboards', allDescendants: true }],
      },
    }),
  });
  if (!response.ok)
    throw new Error(`The local Firestore answered ${response.status}.`);
  const rows = await response.json();
  return JSON.stringify(rows.map((row) => row.document ?? null));
}

const countOf = (boards, id) => boards.split(`"stringValue":"${id}"`).length;

export async function untilSaved({
  before,
  widgets,
  read = savedBoards,
  pause = (ms) => new Promise((done) => setTimeout(done, ms)),
  tries = 60,
}) {
  const arrived = (now) =>
    widgets.every((id) => countOf(now, id) > countOf(before, id));
  let last = await read();
  let quiet = 0;
  for (let i = 0; i < tries; i++) {
    await pause(500);
    const now = await read();
    quiet = now === last ? quiet + 1 : 0;
    last = now;
    if (quiet >= 5 && arrived(now)) return;
  }
  throw new Error('The board never finished saving, so it was not reloaded.');
}

async function prepare(page, options, base) {
  const ready = async () => {
    await page.waitForLoadState('load');
    if (options.path === '/')
      await page
        .locator('[title="Open Menu"]')
        .waitFor({ state: 'visible', timeout: 60000 });
  };
  await page.goto(base + options.path);
  await ready();
  const before = options.saves && options.reload ? await savedBoards() : null;
  for (const id of options.widget)
    await page
      .locator(`button[data-tool-id="${id}"]`)
      .first()
      .evaluate((el) => el.click());
  if (options.widget.length)
    await page.locator('.widget').last().waitFor({ timeout: 30000 });
  if (options.settings) {
    await page
      .locator('.widget')
      .last()
      .click({ position: { x: 20, y: 20 } });
    await page
      .getByRole('button', { name: 'Settings (Alt+S)', exact: true })
      .click();
    await page.getByRole('dialog').first().waitFor({ timeout: 15000 });
  }
  for (const name of options.click) {
    const byRole = ['button', 'tab', 'link', 'menuitem', 'switch'].map((role) =>
      page.getByRole(role, { name, exact: true })
    );
    const target = byRole.reduce((all, next) => all.or(next)).first();
    await target.click({ timeout: 15000 });
  }
  if (options.reload) {
    if (options.saves) await untilSaved({ before, widgets: options.widget });
    else await page.waitForTimeout(2500);
    await page.reload();
    await ready();
  }
  if (options.wait) {
    const css = /^[.#[]/.test(options.wait);
    await (css ? page.locator(options.wait) : page.getByText(options.wait))
      .first()
      .waitFor({ timeout: 30000 });
  }
}

async function main() {
  const options = parseShotArgs(process.argv.slice(2));
  if (options.help) return console.log(USAGE);
  if (options.stop) {
    for (const mode of Object.keys(LAUNCH))
      if (stop(mode)) console.log(`Stopped the ${mode} server.`);
    return;
  }
  const started = Date.now();
  const base = `http://localhost:${await serve(options.saves ? 'saves' : 'isolated')}`;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = resolve(options.out ?? join(RUNS, `${stamp}-shot`));
  mkdirSync(out, { recursive: true });
  const steps = options.steps
    ? (await import(pathToFileURL(resolve(options.steps)).href)).default
    : null;
  const browser = await chromium.launch({
    executablePath: installedChromiums()[0],
  });
  try {
    for (const { name, width, height } of options.sizes) {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
        hasTouch: name === 'phone',
        isMobile: name === 'phone',
      });
      const page = await context.newPage();
      const errors = new Set();
      page.on('pageerror', (error) => errors.add(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.add(message.text());
      });
      await page.addInitScript(
        (value) => localStorage.setItem('authBypassFeatureOverrides', value),
        JSON.stringify(options.flags)
      );
      let count = 0;
      const shoot = async (label) => {
        await page.evaluate(() => document.fonts.ready);
        await dismissLocalToasts(page);
        await page.waitForTimeout(400);
        const file = join(out, `${name}${label ? `-${label}` : ''}.png`);
        await page.screenshot({ path: file });
        count++;
        console.log(file);
      };
      try {
        await prepare(page, options, base);
        if (steps) await steps(page, { shoot, size: name, base });
        if (!count) await shoot('');
      } catch (error) {
        await shoot('FAILED').catch(() => undefined);
        throw error;
      }
      const clipped = await clippedLabels(page);
      if (clipped.length) console.log(`  cut-off text: ${clipped.join(' | ')}`);
      const real = [...errors].filter(isRealError);
      if (real.length)
        console.log(
          `  page errors:\n${real.map((e) => `    ${e.slice(0, 300)}`).join('\n')}`
        );
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(`Failed: ${error.message}`);
    process.exitCode = 1;
  }
}

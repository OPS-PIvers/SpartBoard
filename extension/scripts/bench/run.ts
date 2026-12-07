// Web tour playback benchmark: records each scenario's clues, plays it through the real extension, and times every step change.
// Usage: node scripts/build.ts --bench && node scripts/bench/run.ts --label=baseline [--runs=3] [--throttle=1,4] [--only=basic,heavy] [--video]
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  type BrowserContext,
  type Frame,
  type Page,
  type Worker,
} from '@playwright/test';
import { SCENARIOS, type BenchScenario } from './scenarios.ts';
import { redrawnSteps, waitPlan } from './plan.ts';
import { LAUNCHER, OTHER_PORT, SITE, startServers } from './server.ts';
import type { WebTourStartMessage } from '../../../components/tours/web/extensionProtocol.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// SB_BENCH_EXT plays another build, e.g. a copy of the bench build from before a change.
const EXT = process.env.SB_BENCH_EXT ?? path.join(HERE, '../../dist/bench');
const CAPTURE = path.join(EXT, 'bench-capture.js');
const RESULTS = path.join(HERE, 'results');
/** How long the "teacher" reads a lit step before clicking it. */
const DWELL_MS = 500;
const STEP_TIMEOUT_MS = 8000;
/** The tick's length plus slack: a control found by then glides in on the rhythm. */
const TICK_WINDOW_MS = 250;
/** How soon after the last click a rushing learner clicks the next control. */
const RUSH_MS = 60;
const VIEWPORT = { width: 1366, height: 768 };
/** A step is lit when the overlay commits a spotlight box to the page, in the frame it is then painted. */
const LIT = 'paint';

const arg = (name: string, fallback: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ??
  fallback;
const flag = (name: string) => process.argv.includes(`--${name}`);

interface Mark {
  name: string;
  t: number;
  token?: string;
  ms?: number;
  kind?: string;
  type?: string;
  phase?: string;
  status?: string;
  current?: number;
  rect?: { x: number; y: number; width: number; height: number } | null;
  spot?: boolean;
  plain?: boolean;
}

export interface Transition {
  step: number;
  /** Step 1 only: from the tour page starting to load to its first spotlight. */
  firstLit?: number | null;
  actToSeek: number | null;
  seekToMatch: number | null;
  matchToLit: number | null;
  actToLit: number | null;
  /** From the target's content arriving (a page's `ready` mark, else the click) to the lit step. */
  readyToLit: number | null;
  /** Time the spotlight was gone between the click and the next lit step. */
  dark: number;
  /** Time the tip sat centred, away from any target, between the click and the next lit step. */
  centred: number;
  runs: number;
  runMsTotal: number;
  runMsMax: number;
  longTaskMs: number;
  maxFrameGap: number;
  fellBack: boolean;
  /** The step showed its picture fallback at some point (TOURS_10X.md P7). */
  fallback?: boolean;
  /** The step's tip came back after another step's was drawn. */
  redrawn?: boolean;
  /** From the page settling (the tick) to the tip coming in, when the step followed the learner's action (P1). */
  settleToTip?: number | null;
  /** A `waits` step: its control comes late on purpose, so the chip should show. */
  waitsByDesign?: boolean;
  /** The chip showed for a `waits` step and the tip reopened when its control came (P4). */
  waited?: boolean;
}

const settleTimes = (rows: Transition[]) =>
  rows
    .map((r) => r.settleToTip)
    .filter((x): x is number => typeof x === 'number');

const INIT = () => {
  const log = (o: Record<string, unknown>) =>
    console.debug(`[sbmain] ${JSON.stringify(o)}`);
  addEventListener(
    'pointerdown',
    (e) => log({ name: 'down', t: performance.timeOrigin + e.timeStamp }),
    true
  );
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        log({
          name: 'longtask',
          t: performance.timeOrigin + e.startTime,
          ms: e.duration,
        });
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // No long task timing in this frame.
  }
  if (window === window.top) {
    log({ name: 'nav', t: performance.timeOrigin });
    const gaps: [number, number][] = [];
    let last = 0;
    const tick = (ts: number) => {
      if (last && ts - last > 20)
        gaps.push([performance.timeOrigin + last, ts - last]);
      last = ts;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    (window as unknown as { __sbGaps: [number, number][] }).__sbGaps = gaps;
  }
};

const frameUrl = (id: 'ed' | 'wd') =>
  id === 'ed'
    ? `${SITE}/editor.html`
    : `https://127.0.0.1:${OTHER_PORT}/widget.html`;

function frameOf(page: Page, id?: 'ed' | 'wd'): Frame {
  if (!id) return page.mainFrame();
  const f = page.frames().find((fr) => fr.url().startsWith(frameUrl(id)));
  if (!f) throw new Error(`frame ${id} not loaded`);
  return f;
}

async function record(
  ctx: BrowserContext,
  sc: BenchScenario
): Promise<WebTourStartMessage> {
  const page = await ctx.newPage();
  await page.goto(SITE + sc.start);
  const steps: WebTourStartMessage['tour']['steps'] = [];
  for (const [i, st] of sc.steps.entries()) {
    if (st.frame)
      await page.waitForFunction(
        (u) =>
          [...document.querySelectorAll('iframe')].some((f) =>
            f.src.startsWith(u)
          ),
        frameUrl(st.frame)
      );
    const frame = st.frame
      ? await (async () => {
          for (let n = 0; n < 50; n++) {
            try {
              return frameOf(page, st.frame);
            } catch {
              await page.waitForTimeout(100);
            }
          }
          return frameOf(page, st.frame);
        })()
      : page.mainFrame();
    const loc = frame.locator(st.target).first();
    await loc.waitFor({ state: 'visible' });
    await loc.scrollIntoViewIfNeeded();
    if (!(await frame.evaluate(() => '__sbCapture' in globalThis)))
      await frame.addScriptTag({ path: CAPTURE });
    const clues = await loc.evaluate((el) =>
      (
        globalThis as unknown as {
          __sbCapture: (e: Element) => Record<string, unknown>;
        }
      ).__sbCapture(el)
    );
    const pathPattern = st.path ?? sc.start;
    steps.push({
      id: `s${i}`,
      label: `Step ${i + 1}`,
      text: `Click the highlighted control (${sc.name} ${i + 1}).`,
      web: {
        urlPattern: SITE + pathPattern,
        action: 'click',
        locator: {
          ...clues,
          ...(st.frame
            ? {
                frames: [
                  {
                    urlPattern: frameUrl(st.frame),
                    index: st.frame === 'ed' ? 0 : 1,
                  },
                ],
              }
            : {}),
        },
      },
    });
    await loc.click();
  }
  await page.close();
  return {
    type: 'web-tour/start',
    startUrl: SITE + sc.start,
    stepIndex: 0,
    tour: {
      setId: `bench-${sc.name}`,
      version: 1,
      title: `Bench ${sc.name}`,
      steps,
    },
  };
}

const withTimeout = <T>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([
    p,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(what)), ms)
    ),
  ]);

const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};

const DEBUG_PORT = 9333;

/** The browser's own debugging socket, which can stop the extension's worker the way Chrome does when it idles. */
async function browserDebugger() {
  const version = (await (
    await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)
  ).json()) as { webSocketDebuggerUrl: string };
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map<number, (v: unknown) => void>();
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as { id?: number; result?: unknown };
    const resolve = typeof m.id === 'number' ? pending.get(m.id) : undefined;
    if (typeof resolve === 'function') resolve(m.result);
  };
  const send = <T>(method: string, params: Record<string, unknown> = {}) =>
    new Promise<T>((r) => {
      const n = ++id;
      pending.set(n, r as (v: unknown) => void);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  return {
    async stopWorker() {
      const { targetInfos } = await send<{
        targetInfos: { targetId: string; type: string; url: string }[];
      }>('Target.getTargets');
      const sw = targetInfos.find(
        (t) =>
          t.type === 'service_worker' && t.url.startsWith('chrome-extension://')
      );
      if (sw) await send('Target.closeTarget', { targetId: sw.targetId });
    },
    close: () => ws.close(),
  };
}

let cold: Awaited<ReturnType<typeof browserDebugger>> | null = null;
/** Where the current play is, so a timeout says what it was waiting on. */
let phase = '';

async function play(
  ctx: BrowserContext,
  extId: string,
  sc: BenchScenario,
  msg: WebTourStartMessage,
  throttle: number
): Promise<{ transitions: Transition[]; presses: PressCost[] }> {
  const launcher = await ctx.newPage();
  await launcher.goto(LAUNCHER);
  const marks: Mark[] = [];
  const start = async () => {
    const opened = ctx.waitForEvent('page', { timeout: 10000 });
    const reply: unknown = await withTimeout(
      launcher.evaluate(
        ([id, m]) =>
          (
            globalThis as unknown as { chrome: typeof chrome }
          ).chrome.runtime.sendMessage<unknown, unknown>(id, m),
        [extId, msg] as const
      ),
      10000,
      'no reply to the start message'
    );
    try {
      return await opened;
    } catch (err) {
      console.warn(
        `start of ${sc.name} opened no tab: ${JSON.stringify(reply)}`
      );
      throw err;
    }
  };
  phase = 'start';
  const page = await start().catch(start);
  // --diagnose: say why a page crashed, with the tab's memory just before, instead of only retrying.
  let lastHeap = 0;
  if (flag('diagnose')) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    const sample = setInterval(() => {
      cdp
        .send('Performance.getMetrics')
        .then(({ metrics }) => {
          lastHeap =
            metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? lastHeap;
        })
        .catch(() => undefined);
    }, 500);
    page.on('close', () => clearInterval(sample));
    page.on('crash', () => {
      clearInterval(sample);
      console.warn(
        `CRASH ${sc.name} at ${phase}: JS heap ${(lastHeap / 1e6).toFixed(0)} MB, free ${(os.freemem() / 1e6).toFixed(0)} MB`
      );
    });
  }
  page.on('console', (c) => {
    const text = c.text();
    const m = /^\[sb(?:bench|main)\] (.*)$/.exec(text);
    if (m) marks.push(JSON.parse(m[1]) as Mark);
  });
  if (throttle > 1) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  }
  const waitFor = async <T>(fn: () => T | undefined, ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = fn();
      if (v !== undefined) return v;
      await page.waitForTimeout(10);
    }
    return undefined;
  };
  const steps = sc.steps;
  const plan = waitPlan(steps);
  // Per waited step: the click before the wait, the click after it, and whether its spotlight never came.
  const actBefore = new Map<number, number>();
  const clickAfter = new Map<number, number>();
  const fellBack = new Map<number, boolean>();
  let lastClick = 0;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].play === 'skip') continue;
    const w = plan[i];
    if (w !== null) {
      phase = `step ${w + 1}: waiting for its spotlight`;
      const since = lastClick;
      actBefore.set(w, since);
      const lit = await waitFor(() => {
        const match = marks.find(
          (m) =>
            m.name === 'match' && m.token?.startsWith(`${w}:`) && m.t >= since
        );
        if (!match) return undefined;
        return marks.find((m) => m.name === LIT && m.rect && m.t >= match.t);
      }, STEP_TIMEOUT_MS);
      fellBack.set(w, !lit);
      await page.waitForTimeout(DWELL_MS);
      // --cold: Chrome stops an idle extension worker after 30s, so a slow reader's click wakes a fresh one.
      if (cold) {
        await cold.stopWorker();
        await page.waitForTimeout(200);
      }
    } else {
      await page.waitForTimeout(RUSH_MS);
    }
    for (const sel of steps[i].presses ?? []) {
      phase = `step ${i + 1}: pressing ${sel}`;
      await frameOf(page, steps[i].frame)
        .locator(sel)
        .first()
        .click({ timeout: 5000 });
      await page.waitForTimeout(150);
    }
    phase = `step ${i + 1}: clicking`;
    const before = marks.length;
    const frame = frameOf(page, steps[i].frame);
    await frame.locator(steps[i].target).first().click({ timeout: 5000 });
    const down = await waitFor(
      () => marks.slice(before).find((m) => m.name === 'down'),
      2000
    );
    lastClick = down?.t ?? Date.now();
    if (w !== null) clickAfter.set(w, lastClick);
  }
  phase = 'waiting for done';
  await waitFor(
    () => marks.find((m) => m.name === 'render' && m.status === 'done'),
    STEP_TIMEOUT_MS
  );
  phase = 'reading frame gaps';
  const gaps = await page.evaluate(
    () =>
      (window as unknown as { __sbGaps?: [number, number][] }).__sbGaps ?? []
  );
  phase = 'closing';
  await page.close();
  await launcher.close();
  phase = 'done';
  if (flag('dump'))
    writeFileSync(
      path.join(os.tmpdir(), `sb-bench-marks-${sc.name}-${throttle}x.json`),
      JSON.stringify(
        { clicks: Object.fromEntries(clickAfter), marks, gaps },
        null,
        1
      )
    );

  const out: Transition[] = [];
  const renders = marks.filter((m) => m.name === 'render');
  const rhythmMarks = marks.filter((m) => m.name === 'rhythm');
  // A tip is drawn twice when the worker's renders or the overlay's own tip go back to a step.
  const redrawn = new Set([
    ...redrawnSteps(renders),
    ...redrawnSteps(rhythmMarks.filter((m) => m.phase === 'ready')),
  ]);
  const nav = marks.find((m) => m.name === 'nav');
  const firstMatch = marks.find(
    (m) => m.name === 'match' && m.token?.startsWith('0:')
  );
  const firstPaint = firstMatch
    ? marks.find((m) => m.name === LIT && m.rect && m.t >= firstMatch.t)
    : undefined;
  const firstLit = nav && firstPaint ? firstPaint.t - nav.t : null;
  for (const i of [...actBefore.keys()].filter((w) => w > 0)) {
    const act = actBefore.get(i) ?? 0;
    const tok = (m: Mark) => m.token?.startsWith(`${i}:`) && m.t >= act;
    const seek = marks.find((m) => m.name === 'seek' && tok(m));
    const match = marks.find((m) => m.name === 'match' && tok(m));
    const lit = match
      ? marks.find((m) => m.name === LIT && m.rect && m.t >= match.t)
      : undefined;
    const end = lit?.t ?? clickAfter.get(i) ?? act;
    // Time a view flag was true inside [act, end], from the overlay's 'view' marks.
    const during = (key: 'spot' | 'plain', want: boolean) => {
      const views = marks.filter((m) => m.name === 'view');
      let on = views.filter((m) => m.t < act).at(-1)?.[key] === want;
      let from = act;
      let total = 0;
      for (const v of views.filter((m) => m.t >= act && m.t <= end)) {
        if (on) total += v.t - from;
        on = v[key] === want;
        from = v.t;
      }
      return on ? total + (end - from) : total;
    };
    const runs = marks.filter((m) => m.name === 'run' && tok(m));
    const ready = marks.find(
      (m) => m.name === 'ready' && m.t >= act && m.t <= end
    );
    const winEnd = end + 300;
    out.push({
      step: i,
      ...(i === 1 ? { firstLit } : {}),
      actToSeek: seek ? seek.t - act : null,
      seekToMatch: seek && match ? match.t - seek.t : null,
      matchToLit: match && lit ? lit.t - match.t : null,
      actToLit: lit ? lit.t - act : null,
      readyToLit: lit ? lit.t - Math.max(act, ready?.t ?? act) : null,
      dark: lit ? during('spot', false) : 0,
      centred: lit ? during('plain', true) : 0,
      runs: runs.length,
      runMsTotal: runs.reduce((s, r) => s + (r.ms ?? 0), 0),
      runMsMax: Math.max(0, ...runs.map((r) => r.ms ?? 0)),
      longTaskMs: marks
        .filter((m) => m.name === 'longtask' && m.t >= act && m.t <= winEnd)
        .reduce((s, m) => s + (m.ms ?? 0), 0),
      maxFrameGap: Math.max(
        0,
        ...gaps.filter(([t]) => t >= act && t <= winEnd).map(([, d]) => d)
      ),
      fellBack: fellBack.get(i) ?? false,
      fallback: renders.some(
        (m) => m.current === i + 1 && m.status === 'fallback'
      ),
      redrawn: redrawn.has(i + 1),
      settleToTip: (() => {
        const mine = rhythmMarks.filter(
          (m) => m.current === i + 1 && m.t >= act
        );
        const ticked = mine.find((m) => m.phase === 'tick');
        const ready = ticked
          ? mine.find((m) => m.phase === 'ready' && m.t >= ticked.t)
          : undefined;
        // Only where the next control was there by the end of the tick; later content is readyToLit's.
        const inTime =
          !!match && !!ticked && match.t <= ticked.t + TICK_WINDOW_MS;
        return ticked && ready && inTime ? ready.t - ticked.t : null;
      })(),
      waitsByDesign: !!steps[i].waits,
      waited:
        !!steps[i].waits &&
        renders.some((m) => m.current === i + 1 && m.status === 'fallback') &&
        !!lit,
    });
  }
  return { transitions: out, presses: pressCosts(marks) };
}

/** One press event's catch-up handler, timed in the frame (TOURS_10X.md P2). */
export interface PressCost {
  type: string;
  ms: number;
  /** The handler turned its event's task into a long task. */
  longTask: boolean;
}

function pressCosts(marks: Mark[]): PressCost[] {
  const longTasks = marks.filter((m) => m.name === 'longtask');
  return (
    marks
      // A click-ahead's settle wait starts in its own task with one layout read; held to the same limit.
      .filter((m) => m.name === 'press' || m.name === 'settlestart')
      .map((p) => {
        const ms = p.ms ?? 0;
        return {
          type: p.name === 'settlestart' ? 'settle start' : (p.type ?? ''),
          ms,
          // Attributable when the task would have stayed under 50ms without the handler.
          longTask: longTasks.some(
            (lt) =>
              lt.t <= p.t &&
              lt.t + (lt.ms ?? 0) >= p.t - ms &&
              (lt.ms ?? 0) - ms < 50
          ),
        };
      })
  );
}

export interface ScenarioResult {
  scenario: string;
  throttle: number;
  transitions: Transition[];
  presses?: PressCost[];
}

export function summarize(all: Transition[]) {
  // A step meant to wait is timed by the site, not the tour; it is checked for the chip instead.
  const rows = all.filter((r) => !r.waitsByDesign);
  const lit = rows
    .map((r) => r.actToLit)
    .filter((x): x is number => x !== null);
  return {
    transitions: all.length,
    fellBack: all.filter((r) => r.fellBack).length,
    fallbacks: rows.filter((r) => r.fallback).length,
    waitedMissing: all.filter((r) => r.waitsByDesign && !r.waited).length,
    settleToTipP95: pct(settleTimes(rows), 95),
    settleToTipMin: Math.min(...settleTimes(rows)),
    redrawn: rows.filter((r) => r.redrawn).length,
    actToLitMedian: median(lit),
    actToLitP95: pct(lit, 95),
    readyToLitMedian: median(
      rows.map((r) => r.readyToLit).filter((x): x is number => x !== null)
    ),
    readyToLitP95: pct(
      rows.map((r) => r.readyToLit).filter((x): x is number => x !== null),
      95
    ),
    darkMedian: median(rows.map((r) => r.dark)),
    darkP95: pct(
      rows.map((r) => r.dark),
      95
    ),
    centredP95: pct(
      rows.map((r) => r.centred),
      95
    ),
    runMsP95: pct(
      rows.map((r) => r.runMsMax),
      95
    ),
    longTaskMsTotal: rows.reduce((s, r) => s + r.longTaskMs, 0),
    maxFrameGapP95: pct(
      rows.map((r) => r.maxFrameGap),
      95
    ),
    firstLitMedian: median(
      rows
        .map((r) => r.firstLit)
        .filter((x): x is number => typeof x === 'number')
    ),
  };
}

/** CI limits (--budget) at 1x CPU: loose enough for a shared runner, tight enough to catch the old hitches coming back. */
export const BUDGETS = {
  /** Click to the next spotlight: the page's settle (120ms quiet, 1s cap) and the 200ms tick come first (TOURS_10X.md P1). */
  actToLitP95: 700,
  /** Content arriving to its spotlight, which also waits for the settle and the tick. */
  readyToLitP95: 500,
  /** One search, at its worst (the gradebook took 60-90ms before). */
  runMsP95: 60,
  /** Longest frame the page skipped around a step change. */
  maxFrameGapP95: 150,
  /** Time the spotlight blinked out between steps. */
  darkP95: 150,
} as const;

type Budget = Record<keyof typeof BUDGETS, number>;

/** The catch-up handler runs inside the learner's press, so it may never search (TOURS_10X.md P2). */
const PRESS_BUDGET_MS = 9;

/** Scenarios held to their own limits: late content used to wait 250ms more and blank the spotlight for a second. */
const SCENARIO_BUDGETS: Record<string, Partial<Budget>> = {
  spa: { darkP95: 300 },
};

/** The rhythm from settle to tip (P1): about half a second, never instant, never a long hang. */
const RHYTHM_MIN_MS = 400;
const RHYTHM_P95_MS = 650;

function overBudget(results: ScenarioResult[]): string[] {
  const out: string[] = [];
  for (const r of results) {
    const s = summarize(r.transitions);
    if (s.fellBack > 0)
      out.push(`${r.scenario}: ${s.fellBack} steps fell back to the picture`);
    if (s.fallbacks > 0)
      out.push(
        `${r.scenario}: ${s.fallbacks} steps showed the picture fallback`
      );
    if (s.redrawn > 0)
      out.push(`${r.scenario}: ${s.redrawn} steps drew their tip twice`);
    if (s.waitedMissing > 0)
      out.push(
        `${r.scenario}: ${s.waitedMissing} late steps never showed the waiting chip and reopened`
      );
    if (s.settleToTipMin < RHYTHM_MIN_MS)
      out.push(
        `${r.scenario} ${r.throttle}x: a tip came ${s.settleToTipMin.toFixed(0)}ms after the page settled < ${RHYTHM_MIN_MS}ms`
      );
    if (s.settleToTipP95 > RHYTHM_P95_MS)
      out.push(
        `${r.scenario} ${r.throttle}x: settle to tip p95 ${s.settleToTipP95.toFixed(0)}ms > ${RHYTHM_P95_MS}ms`
      );
    for (const p of r.presses ?? []) {
      if (p.ms > PRESS_BUDGET_MS)
        out.push(
          `${r.scenario} ${r.throttle}x: a ${p.type} handler took ${p.ms.toFixed(1)}ms > ${PRESS_BUDGET_MS}ms`
        );
      if (p.longTask)
        out.push(
          `${r.scenario} ${r.throttle}x: a long task ran during a ${p.type} handler`
        );
    }
    const limits: Budget = { ...BUDGETS, ...SCENARIO_BUDGETS[r.scenario] };
    for (const [key, limit] of Object.entries(limits) as [
      keyof Budget,
      number,
    ][]) {
      // Spa and slow content arrives late on purpose, so its click time is the app's, not ours.
      if (key === 'actToLitP95' && r.scenario === 'spa') continue;
      // The slow site removes the control while it loads, so the spotlight is out for the site's time.
      if (r.scenario === 'slow' && (key === 'actToLitP95' || key === 'darkP95'))
        continue;
      const v = s[key];
      if (v > limit)
        out.push(
          `${r.scenario} ${r.throttle}x: ${key} ${v.toFixed(0)}ms > ${limit}ms`
        );
    }
  }
  return out;
}

/** How long one play may take before its browser is presumed hung and replaced. */
const PLAY_TIMEOUT_MS = 120_000;

async function launch(label: string) {
  const profile = path.join(os.tmpdir(), `sb-bench-profile-${Date.now()}`);
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: !flag('headed'),
    channel: 'chromium',
    // A browser other than Playwright's own, e.g. a preinstalled Chromium (SB_BENCH_CHROMIUM).
    ...(process.env.SB_BENCH_CHROMIUM
      ? { executablePath: process.env.SB_BENCH_CHROMIUM }
      : {}),
    viewport: VIEWPORT,
    ignoreHTTPSErrors: true,
    ...(flag('video')
      ? {
          recordVideo: {
            dir: path.join(RESULTS, `video-${label}`),
            size: VIEWPORT,
          },
        }
      : {}),
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--ignore-certificate-errors',
      ...(flag('cold') ? [`--remote-debugging-port=${DEBUG_PORT}`] : []),
      ...(flag('diagnose')
        ? [
            '--enable-logging',
            `--log-file=${path.join(os.tmpdir(), `sb-bench-chrome-${label}.log`)}`,
            '--v=0',
          ]
        : []),
    ],
  });
  await ctx.addInitScript(INIT);
  const sw: Worker =
    ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  cold = flag('cold') ? await browserDebugger() : null;
  return { ctx, extId: new URL(sw.url()).host };
}

async function close(ctx: BrowserContext) {
  cold?.close();
  cold = null;
  await withTimeout(ctx.close(), 15_000, 'browser did not close').catch(
    () => undefined
  );
}

/** Plays one scenario at each throttle, in a fresh browser so one scenario's leftovers never slow the next. */
async function measureScenario(
  sc: BenchScenario,
  label: string,
  runs: number,
  throttles: number[]
): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];
  let { ctx, extId } = await launch(label);
  const msg = await record(ctx, sc);
  for (const throttle of throttles) {
    const transitions: Transition[] = [];
    const presses: PressCost[] = [];
    const attempt = () => {
      const run = play(ctx, extId, sc, msg, throttle);
      // A play abandoned on timeout fails later, once its browser is closed.
      run.catch(() => undefined);
      return withTimeout(run, PLAY_TIMEOUT_MS, 'play timed out');
    };
    const keep = (played: Awaited<ReturnType<typeof play>>) => {
      transitions.push(...played.transitions);
      presses.push(...played.presses);
    };
    for (let r = 0; r < runs; r++) {
      try {
        keep(await attempt());
      } catch (err) {
        console.warn(
          `${sc.name} ${throttle}x run ${r + 1} failed (${String(err)}, at ${phase}); retrying in a new browser`
        );
        await close(ctx);
        ({ ctx, extId } = await launch(label));
        keep(await attempt());
      }
    }
    results.push({ scenario: sc.name, throttle, transitions, presses });
    const s = summarize(transitions);
    if (presses.length > 0)
      console.log(
        `${sc.name.padEnd(7)} ${throttle}x  press handler max ${Math.max(...presses.map((p) => p.ms)).toFixed(1)}ms  p95 ${pct(
          presses.map((p) => p.ms),
          95
        ).toFixed(
          1
        )}ms  long tasks during a press ${presses.filter((p) => p.longTask).length}/${presses.length}`
      );
    console.log(
      `${sc.name.padEnd(7)} ${throttle}x  click->lit median ${s.actToLitMedian.toFixed(0)}ms p95 ${s.actToLitP95.toFixed(0)}ms  ready->lit p95 ${s.readyToLitP95.toFixed(0)}ms  dark p95 ${s.darkP95.toFixed(0)}ms  centred p95 ${s.centredP95.toFixed(0)}ms  search p95 ${s.runMsP95.toFixed(1)}ms  long tasks ${s.longTaskMsTotal.toFixed(0)}ms  frame gap p95 ${s.maxFrameGapP95.toFixed(0)}ms  first step ${s.firstLitMedian.toFixed(0)}ms  fell back ${s.fellBack}/${s.transitions}  fallback shown ${s.fallbacks}  tip redrawn ${s.redrawn}  settle->tip p95 ${s.settleToTipP95.toFixed(0)}ms min ${s.settleToTipMin.toFixed(0)}ms`
    );
  }
  await close(ctx);
  return results;
}

async function main() {
  const label = arg('label', 'run');
  const runs = Number(arg('runs', '3'));
  const throttles = arg('throttle', '1,4').split(',').map(Number);
  const only = arg('only', '');
  const scenarios = only
    ? SCENARIOS.filter((s) => only.split(',').includes(s.name))
    : SCENARIOS;
  const stop = await startServers();
  try {
    const results: ScenarioResult[] = [];
    for (const sc of scenarios)
      results.push(...(await measureScenario(sc, label, runs, throttles)));
    if (flag('budget')) {
      // Shared CI runners stall at random, so a scenario over budget is measured once more and only a repeat fails.
      const missed = new Set(
        overBudget(results).map((line) => line.split(/[ :]/)[0])
      );
      for (const sc of scenarios.filter((x) => missed.has(x.name))) {
        console.warn(`${sc.name} was over budget; measuring it once more`);
        const again = await measureScenario(sc, label, runs, throttles);
        results.splice(
          0,
          results.length,
          ...results.filter((r) => r.scenario !== sc.name),
          ...again
        );
      }
    }
    mkdirSync(RESULTS, { recursive: true });
    const file = path.join(RESULTS, `${label}.json`);
    writeFileSync(
      file,
      `${JSON.stringify({ label, runs, at: new Date().toISOString(), results }, null, 2)}\n`
    );
    console.log(`Wrote ${path.relative(process.cwd(), file)}`);
    if (flag('budget')) {
      const over = overBudget(results);
      for (const line of over) console.error(`Over budget: ${line}`);
      if (over.length) process.exitCode = 1;
      else console.log('Every scenario is within its budget.');
    }
  } finally {
    await stop();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();

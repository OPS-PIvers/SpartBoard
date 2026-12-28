import {
  parseIntakePageMessage,
  stepForPage,
  targetForPage,
  type IntakeDraft,
  type IntakeTarget,
  type RecordedWebStep,
} from '@/components/tours/web/recorderProtocol';

const JOBS_KEY = 'recorder.jobs';
const SAVED_KEY = 'recorder.saved';
const DONE_KEY = 'recorder.done';
const INTAKE_PATH = '/web-tour-intake';
const BATCH = 10;
const DONE_KEPT = 20;

export interface IntakeJob {
  jobId: string;
  target: IntakeTarget;
  setId?: string;
  title: string;
  steps: RecordedWebStep[];
  failed?: boolean;
}

export interface IntakeStatus {
  phase: 'none' | 'opening' | 'signin' | 'denied' | 'ready';
  drafts: IntakeDraft[];
  pending: number;
  failed: boolean;
  saved: { setId: string; title: string; origin: string } | null;
}

const session = () => chrome.storage.session;

const readJobs = async (): Promise<IntakeJob[]> => {
  const got = (await session().get(JOBS_KEY))[JOBS_KEY];
  return Array.isArray(got) ? (got as IntakeJob[]) : [];
};
const writeJobs = (jobs: IntakeJob[]) => session().set({ [JOBS_KEY]: jobs });

const readDone = async (): Promise<Record<string, string>> =>
  ((await session().get(DONE_KEY))[DONE_KEY] as
    Record<string, string> | undefined) ?? {};

let jobsChain: Promise<unknown> = Promise.resolve();
const withJobs = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = jobsChain.then(fn);
  jobsChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};

export function createIntake(origins: readonly string[], notify: () => void) {
  let port: chrome.runtime.Port | null = null;
  let portOrigin = origins[0] ?? '';
  let phase: IntakeStatus['phase'] = 'none';
  let drafts: IntakeDraft[] = [];
  let pageProtocol = 0;
  const forPage = (steps: RecordedWebStep[]) =>
    steps.map((s) => stepForPage(s, pageProtocol));
  let openedTab: number | null = null;
  const awaitingDraft = new Set<string>();

  const post = (msg: object) => {
    try {
      port?.postMessage(msg);
    } catch {
      // Closed; the next ensure() reopens the tab and the jobs go again.
    }
  };

  const flush = async () => {
    if (!port || phase !== 'ready') return;
    for (const job of await readJobs()) {
      if (job.failed) continue;
      if (job.target.kind === 'new' && !job.setId) {
        if (awaitingDraft.has(job.jobId)) continue;
        awaitingDraft.add(job.jobId);
        post({
          type: 'intake/save',
          jobId: job.jobId,
          target: targetForPage(job.target, pageProtocol),
          steps: forPage(job.steps.slice(0, BATCH)),
        });
        continue;
      }
      const target: IntakeTarget = job.setId
        ? { kind: 'append', setId: job.setId }
        : job.target;
      for (let i = 0; i < job.steps.length; i += BATCH)
        post({
          type: 'intake/save',
          jobId: job.jobId,
          target,
          steps: forPage(job.steps.slice(i, i + BATCH)),
        });
    }
  };

  const closeOpenedTab = async () => {
    if (openedTab === null || (await readJobs()).length > 0) return;
    const tabId = openedTab;
    openedTab = null;
    await chrome.tabs.remove(tabId).catch(() => undefined);
  };

  const pickOrigin = async (): Promise<string> => {
    const tabs = await chrome.tabs
      .query({ url: origins.map((o) => `${o}/*`) })
      .catch(() => []);
    for (const tab of tabs) {
      const origin = tab.url ? new URL(tab.url).origin : '';
      if (origins.includes(origin)) return origin;
    }
    return origins[0] ?? '';
  };

  return {
    handlePort(p: chrome.runtime.Port) {
      port?.disconnect();
      port = p;
      awaitingDraft.clear();
      pageProtocol = 0;
      const url = p.sender?.url;
      if (url) portOrigin = new URL(url).origin;
      p.onMessage.addListener((raw) => {
        void (async () => {
          if (port !== p) return;
          const msg = parseIntakePageMessage(raw);
          if (!msg) return;
          if (msg.type === 'intake/ready') {
            phase = 'ready';
            drafts = msg.drafts;
            pageProtocol = msg.protocol ?? 0;
            await flush();
          } else if (msg.type === 'intake/signin') {
            phase = 'signin';
            const tab = p.sender?.tab;
            if (tab?.id !== undefined) {
              await chrome.tabs
                .update(tab.id, { active: true })
                .catch(() => undefined);
              if (tab.windowId !== undefined)
                await chrome.windows
                  .update(tab.windowId, { focused: true })
                  .catch(() => undefined);
            }
          } else if (msg.type === 'intake/denied') {
            phase = 'denied';
          } else {
            const done = await withJobs(async () => {
              const jobs = await readJobs();
              const job = jobs.find((j) => j.jobId === msg.jobId);
              if (!job) return null;
              if (msg.type === 'intake/created') {
                job.setId = msg.setId;
                awaitingDraft.delete(job.jobId);
                await writeJobs(jobs);
                return { flushAfter: true };
              }
              if (msg.type === 'intake/failed') {
                job.failed = true;
                awaitingDraft.delete(job.jobId);
                await writeJobs(jobs);
                return { flushAfter: false };
              }
              job.steps = job.steps.filter((s) => s.id !== msg.stepId);
              const setId =
                job.setId ??
                (job.target.kind === 'append' ? job.target.setId : null);
              await writeJobs(jobs.filter((j) => j.steps.length > 0));
              if (job.steps.length === 0 && setId) {
                const finished: [string, string][] = [
                  ...Object.entries(await readDone()),
                  [job.jobId, setId],
                ];
                await session().set({
                  [DONE_KEY]: Object.fromEntries(finished.slice(-DONE_KEPT)),
                  [SAVED_KEY]: { setId, title: job.title, origin: portOrigin },
                });
                await closeOpenedTab();
              }
              return { flushAfter: false };
            });
            if (!done) return;
            if (done.flushAfter) await flush();
          }
          notify();
        })();
      });
      p.onDisconnect.addListener(() => {
        if (port !== p) return;
        port = null;
        phase = 'none';
        awaitingDraft.clear();
        pageProtocol = 0;
        notify();
      });
    },

    tabRemoved(tabId: number) {
      if (tabId !== openedTab) return;
      openedTab = null;
      if (!port) {
        phase = 'none';
        notify();
      }
    },

    async ensure(): Promise<void> {
      if (port || phase === 'opening') return;
      phase = 'opening';
      notify();
      const origin = await pickOrigin();
      const tab = await chrome.tabs
        .create({ url: `${origin}${INTAKE_PATH}`, active: false })
        .catch(() => null);
      openedTab = tab?.id ?? null;
      if (!tab) phase = 'none';
      notify();
    },

    async save(
      target: IntakeTarget,
      title: string,
      steps: RecordedWebStep[],
      jobId?: string
    ): Promise<string | null> {
      const savedId = await withJobs(async () => {
        const jobs = await readJobs();
        const existing = jobId
          ? jobs.find((j) => j.jobId === jobId)
          : undefined;
        const doneSetId =
          jobId && !existing ? (await readDone())[jobId] : undefined;
        if (jobId && !existing && !doneSetId) return '';
        const job: IntakeJob = existing ?? {
          jobId: jobId ?? crypto.randomUUID(),
          target: doneSetId ? { kind: 'append', setId: doneSetId } : target,
          title,
          steps: [],
        };
        const ids = new Set(job.steps.map((s) => s.id));
        job.steps.push(...steps.filter((s) => !ids.has(s.id)));
        if (!existing) jobs.push(job);
        const stored = await writeJobs(jobs).then(
          () => true,
          () => false
        );
        if (!stored) return null;
        await session().remove(SAVED_KEY);
        return job.jobId;
      });
      if (!savedId) return savedId;
      await this.ensure();
      await flush();
      return savedId;
    },

    async retry(): Promise<void> {
      await withJobs(async () => {
        const jobs = await readJobs();
        for (const job of jobs) delete job.failed;
        await writeJobs(jobs);
      });
      await this.ensure();
      await flush();
    },

    async idle(): Promise<void> {
      await session().remove(SAVED_KEY);
      await closeOpenedTab();
      notify();
    },

    async status(): Promise<IntakeStatus> {
      const jobs = await readJobs();
      const saved = (await session().get(SAVED_KEY))[SAVED_KEY] as
        IntakeStatus['saved'] | undefined;
      return {
        phase,
        drafts,
        pending: jobs.reduce((n, j) => n + j.steps.length, 0),
        failed: jobs.some((j) => j.failed),
        saved: saved ?? null,
      };
    },
  };
}

export type Intake = ReturnType<typeof createIntake>;

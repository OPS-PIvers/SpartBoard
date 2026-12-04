import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, resolveConfig, type ViteDevServer } from 'vite';
import viteConfig from '@/vite.config';
import { devServerFsDeny, VITE_DEFAULT_DENY } from '@/scripts/devServerFsDeny';

const SECRET = 'SECRET-MARKER-do-not-serve';

const DENIED = [
  'scripts/service-account-key.json',
  'scripts/SERVICE-ACCOUNT-KEY.JSON',
  'scripts/service-account-key.json.',
  '.temp-service-account.json',
  'gha-creds-abc123.json',
  'scripts/output/merge-report.json',
  'scripts/OUTPUT/merge-report.json',
  'scripts/output./merge-report.json',
  'stamp-vouched-2026-12-01.json',
  'scripts/stamp-vouched-run.json',
  'scripts/org-seed.json',
  'Data/roster.json',
  'DATA/roster.json',
  'Data./roster.json',
  'Data /roster.json',
  'Quizzes/unit-1.quiz.json',
  'Dashboards/board.json',
  '.tmp.driveupload/file.json',
  '.claude/settings.local.json',
  '.env.local',
  '.env.',
  '.npmrc',
  '.npmrc.',
  '.yarnrc.yml',
  'certs/dev.p12',
  'certs/dev.key.',
  'spartboard-firebase-adminsdk-fbsvc-a1b2c3.json',
  '.git./config',
];

const ALLOWED = [
  'components/plc/teams/data/view.json',
  'components/quizzes/list.json',
  'scripts/org-seed.example.json',
  'scripts/outputs-helper.json',
];

let root: string;
let server: ViteDevServer;
let base: string;

beforeAll(async () => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'fs deny (root) '))
  );
  for (const rel of [...DENIED, ...ALLOWED]) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ marker: SECRET, rel }));
  }
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><p>app</p>');
  server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    server: {
      port: 0,
      host: '127.0.0.1',
      strictPort: false,
      ws: false,
      fs: { deny: devServerFsDeny(root) },
    },
  });
  await server.listen();
  const addr = server.httpServer?.address();
  if (!addr || typeof addr === 'string') throw new Error('no address');
  base = `http://127.0.0.1:${addr.port}`;
}, 60_000);

afterAll(async () => {
  await server?.close();
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

const get = async (url: string) => {
  const res = await fetch(base + url);
  return { status: res.status, body: await res.text() };
};

const urlFor = (rel: string) =>
  '/' + rel.split('/').map(encodeURIComponent).join('/');

describe('dev server refuses credentials and production data', () => {
  it.each(DENIED)('refuses %s', async (rel) => {
    for (const url of [
      urlFor(rel),
      `${urlFor(rel)}?raw`,
      `${urlFor(rel)}?import`,
      `/@fs${root.split(path.sep).join('/')}/${rel}`,
    ]) {
      const { status, body } = await get(url);
      expect(body, url).not.toContain(SECRET);
      expect(status, url).toBe(403);
    }
  });

  it.each(ALLOWED)('still serves %s', async (rel) => {
    const { status, body } = await get(urlFor(rel));
    expect(status).toBe(200);
    expect(body).toContain(SECRET);
  });
});

describe('vite.config.ts', () => {
  it("keeps every one of Vite's own default deny patterns", async () => {
    const resolved = await resolveConfig(
      { root, configFile: false, logLevel: 'silent' },
      'serve'
    );
    const ours = VITE_DEFAULT_DENY.map((p) => p.split('*([. ])').join(''));
    for (const pattern of resolved.server.fs.deny) {
      expect(ours).toContain(pattern);
    }
  });

  it('binds the dev and preview servers to loopback', () => {
    expect(viteConfig.server?.host).toBe('localhost');
    expect(viteConfig.preview?.host).toBe('localhost');
  });

  it('uses the deny list for the repo root', () => {
    expect(viteConfig.server?.fs?.deny).toEqual(
      devServerFsDeny(path.resolve(__dirname, '..'))
    );
  });
});

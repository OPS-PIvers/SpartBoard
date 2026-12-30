#!/usr/bin/env node
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

export const MANIFEST_FILE = 'asset-manifest.json';
export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_BUILDS = 40;
export const FETCH_WORKERS = 32;
const FETCH_TIMEOUT_MS = 30_000;
export const MAX_MISSING_SHARE = 0.5;

/** Keeps previous builds deployed within KEEP_MS (newest first, capped at maxBuilds) and lists their files the new build lacks. */
export function planCarryForward(
  previous,
  current,
  now,
  maxBuilds = MAX_BUILDS
) {
  const prior = Array.isArray(previous?.builds) ? previous.builds : [];
  const kept = prior
    .filter(
      (b) =>
        b &&
        typeof b.id === 'string' &&
        b.id !== current.id &&
        Array.isArray(b.files) &&
        now - Date.parse(b.deployedAt) < KEEP_MS
    )
    .slice(0, maxBuilds - 1);
  const have = new Set(current.files);
  const toFetch = [
    ...new Set(kept.flatMap((b) => b.files).filter((f) => !have.has(f))),
  ];
  const manifest = {
    builds: [
      {
        id: current.id,
        deployedAt: new Date(now).toISOString(),
        files: current.files,
      },
      ...kept,
    ],
  };
  return { toFetch, manifest };
}

/** Drops names that couldn't be fetched from each kept build, so later deploys don't retry and recount them. */
export function dropMissing(manifest, missing) {
  const gone = new Set(missing);
  return {
    builds: manifest.builds.map((b, i) =>
      i === 0 ? b : { ...b, files: b.files.filter((f) => !gone.has(f)) }
    ),
  };
}

/** Rejects names that could escape dist/assets. */
export function isSafeAssetName(name) {
  return (
    typeof name === 'string' &&
    /^[\w.-]+$/.test(name) &&
    name !== '.' &&
    name !== '..'
  );
}

/** Grades the assets that couldn't be fetched: a warning for any, a failure above MAX_MISSING_SHARE. */
export function gradeMissing(missing, attempted, maxShare = MAX_MISSING_SHARE) {
  if (missing === 0) return { level: 'ok', message: '' };
  const share = missing / attempted;
  const percent = Math.round(share * 100);
  const detail = `${missing} of ${attempted} previous asset(s) couldn't be carried forward (${percent}%), so an open tab on an old build may 404 on a dropped chunk.`;
  return share > maxShare
    ? { level: 'error', message: `::error::${detail}` }
    : { level: 'warning', message: `::warning::${detail}` };
}

async function fetchPreviousManifest(siteUrl) {
  try {
    const res = await fetch(`${siteUrl}/${MANIFEST_FILE}?t=${Date.now()}`, {
      cache: 'no-store',
    });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.includes('json')) return null;
    return await res.json();
  } catch (err) {
    console.warn(`No previous asset manifest: ${err.message}`);
    return null;
  }
}

export const MCP_PREFIX = 'mcp/';

/** Splits a manifest entry into the site path and dist folder it lives in. */
export function assetLocation(entry) {
  return entry.startsWith(MCP_PREFIX)
    ? {
        name: entry.slice(MCP_PREFIX.length),
        urlDir: 'mcp-app/assets',
        dir: path.join('mcp-app', 'assets'),
      }
    : { name: entry, urlDir: 'assets', dir: 'assets' };
}

async function fetchAsset(siteUrl, urlDir, name, assetsDir) {
  const res = await fetch(`${siteUrl}/${urlDir}/${name}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || type.includes('text/html')) return false;
  writeFileSync(
    path.join(assetsDir, name),
    Buffer.from(await res.arrayBuffer())
  );
  return true;
}

/** Copies an asset from the last deploy's saved copy; false when that copy lacks it. */
export function copySavedAsset(savedDir, dist, entry) {
  if (!savedDir) return false;
  const { name, dir } = assetLocation(entry);
  const source = path.join(savedDir, dir, name);
  if (!existsSync(source)) return false;
  mkdirSync(path.join(dist, dir), { recursive: true });
  copyFileSync(source, path.join(dist, dir, name));
  return true;
}

async function main() {
  const [siteArg, distArg = 'dist', maxArg, savedDir] = process.argv.slice(2);
  const maxBuilds = Number.parseInt(maxArg ?? '', 10) || MAX_BUILDS;
  if (!siteArg) {
    console.error(
      'Usage: carryForwardAssets.mjs <live-site-url> [dist-dir] [max-builds] [saved-assets-dir]'
    );
    process.exit(1);
  }
  const siteUrl = siteArg.replace(/\/+$/, '');
  const dist = path.resolve(distArg);
  const assetsDir = path.join(dist, 'assets');
  const { buildId } = JSON.parse(
    readFileSync(path.join(dist, 'version.json'), 'utf8')
  );
  const mcpDir = path.join(dist, 'mcp-app', 'assets');
  const mcpFiles = existsSync(mcpDir)
    ? readdirSync(mcpDir)
        .filter(isSafeAssetName)
        .sort()
        .map((f) => MCP_PREFIX + f)
    : [];
  const files = [
    ...readdirSync(assetsDir).filter(isSafeAssetName).sort(),
    ...mcpFiles,
  ];
  const previous = await fetchPreviousManifest(siteUrl);
  const { toFetch, manifest } = planCarryForward(
    previous,
    { id: String(buildId ?? 'unknown'), files },
    Date.now(),
    maxBuilds
  );

  const missing = [];
  const wanted = toFetch.filter((e) => isSafeAssetName(assetLocation(e).name));
  const queue = wanted.filter((e) => !copySavedAsset(savedDir, dist, e));
  const reused = wanted.length - queue.length;
  const worker = async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      let ok = false;
      for (let attempt = 0; attempt < 2 && !ok; attempt++) {
        const loc = assetLocation(name);
        mkdirSync(path.join(dist, loc.dir), { recursive: true });
        ok = await fetchAsset(
          siteUrl,
          loc.urlDir,
          loc.name,
          path.join(dist, loc.dir)
        ).catch(() => false);
      }
      if (!ok) missing.push(name);
    }
  };
  await Promise.all(Array.from({ length: FETCH_WORKERS }, worker));

  writeFileSync(
    path.join(dist, MANIFEST_FILE),
    JSON.stringify(dropMissing(manifest, missing))
  );
  console.log(
    `Carried forward ${toFetch.length - missing.length} asset(s) from ${manifest.builds.length - 1} previous build(s), ${reused} of them from the saved copy; ${missing.length} unavailable.`
  );
  const { level, message } = gradeMissing(missing.length, toFetch.length);
  if (message) console.log(message);
  if (level === 'error') process.exitCode = 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
) {
  await main();
}

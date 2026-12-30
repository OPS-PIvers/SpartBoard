import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  KEEP_MS,
  MAX_BUILDS,
  MAX_MISSING_SHARE,
  MCP_PREFIX,
  assetLocation,
  copySavedAsset,
  dropMissing,
  gradeMissing,
  isSafeAssetName,
  planCarryForward,
} from './carryForwardAssets.mjs';

const NOW = Date.parse('2026-10-13T19:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe('planCarryForward', () => {
  it('starts a manifest on the first deploy and fetches nothing', () => {
    const { toFetch, manifest } = planCarryForward(
      null,
      { id: 'new', files: ['index-A.js'] },
      NOW
    );
    expect(toFetch).toEqual([]);
    expect(manifest.builds).toEqual([
      {
        id: 'new',
        deployedAt: new Date(NOW).toISOString(),
        files: ['index-A.js'],
      },
    ]);
  });

  it("fetches the previous build's chunks the new build no longer has", () => {
    const previous = {
      builds: [
        {
          id: 'old',
          deployedAt: ago(60_000),
          files: ['index-OLD.js', 'Embed-OLD.js', 'react-vendor-SAME.js'],
        },
      ],
    };
    const { toFetch, manifest } = planCarryForward(
      previous,
      { id: 'new', files: ['index-NEW.js', 'react-vendor-SAME.js'] },
      NOW
    );
    expect(toFetch).toEqual(['index-OLD.js', 'Embed-OLD.js']);
    expect(manifest.builds.map((b) => b.id)).toEqual(['new', 'old']);
  });

  it('keeps carried files across several deploys until a build ages out', () => {
    const previous = {
      builds: [
        { id: 'b2', deployedAt: ago(3_600_000), files: ['b2.js'] },
        { id: 'b1', deployedAt: ago(KEEP_MS + 1), files: ['b1.js'] },
      ],
    };
    const { toFetch, manifest } = planCarryForward(
      previous,
      { id: 'b3', files: ['b3.js'] },
      NOW
    );
    expect(toFetch).toEqual(['b2.js']);
    expect(manifest.builds.map((b) => b.id)).toEqual(['b3', 'b2']);
  });

  it('caps how many builds it keeps', () => {
    const previous = {
      builds: Array.from({ length: MAX_BUILDS + 5 }, (_, i) => ({
        id: `b${i}`,
        deployedAt: ago(i * 1000),
        files: [`b${i}.js`],
      })),
    };
    const { manifest } = planCarryForward(
      previous,
      { id: 'new', files: [] },
      NOW
    );
    expect(manifest.builds).toHaveLength(MAX_BUILDS);
  });

  it('takes a smaller cap when one is passed', () => {
    const previous = {
      builds: Array.from({ length: 15 }, (_, i) => ({
        id: `b${i}`,
        deployedAt: ago(i * 1000),
        files: [`b${i}.js`],
      })),
    };
    const { toFetch, manifest } = planCarryForward(
      previous,
      { id: 'new', files: [] },
      NOW,
      10
    );
    expect(manifest.builds).toHaveLength(10);
    expect(toFetch).toHaveLength(9);
  });

  it('does not list the same build twice when the same commit redeploys', () => {
    const previous = {
      builds: [{ id: 'same', deployedAt: ago(1000), files: ['a.js'] }],
    };
    const { toFetch, manifest } = planCarryForward(
      previous,
      { id: 'same', files: ['a.js'] },
      NOW
    );
    expect(toFetch).toEqual([]);
    expect(manifest.builds).toHaveLength(1);
  });

  it('ignores a malformed manifest', () => {
    const { toFetch, manifest } = planCarryForward(
      { builds: [{ id: 3 }, null, { id: 'x', deployedAt: 'nope', files: [] }] },
      { id: 'new', files: [] },
      NOW
    );
    expect(toFetch).toEqual([]);
    expect(manifest.builds).toHaveLength(1);
  });
});

describe('isSafeAssetName', () => {
  it('accepts hashed chunk names and rejects paths', () => {
    expect(isSafeAssetName('Embed-Cx9_a-1.js')).toBe(true);
    expect(isSafeAssetName('../firebase.json')).toBe(false);
    expect(isSafeAssetName('a/b.js')).toBe(false);
    expect(isSafeAssetName('..')).toBe(false);
  });
});

describe('gradeMissing', () => {
  it('stays quiet when every asset was carried forward', () => {
    expect(gradeMissing(0, 40)).toEqual({ level: 'ok', message: '' });
  });

  it('warns with the count when a few assets are missing', () => {
    const { level, message } = gradeMissing(3, 40);
    expect(level).toBe('warning');
    expect(message).toMatch(/^::warning::3 of 40 previous asset/);
  });

  it('fails when more than the allowed share is missing', () => {
    expect(gradeMissing(21, 40).level).toBe('error');
    expect(gradeMissing(20, 40).level).toBe('warning');
    expect(MAX_MISSING_SHARE).toBe(0.5);
  });
});

describe('dropMissing', () => {
  it('removes unfetched names from kept builds and leaves the new build alone', () => {
    const manifest = {
      builds: [
        { id: 'new', deployedAt: 'x', files: ['a.js', 'gone.js'] },
        { id: 'old', deployedAt: 'y', files: ['gone.js', 'b.js'] },
      ],
    };
    const next = dropMissing(manifest, ['gone.js']);
    expect(next.builds[0].files).toEqual(['a.js', 'gone.js']);
    expect(next.builds[1].files).toEqual(['b.js']);
    expect(manifest.builds[1].files).toEqual(['gone.js', 'b.js']);
  });
});

describe('assetLocation', () => {
  it('maps card page entries to the mcp-app assets folder', () => {
    expect(assetLocation(`${MCP_PREFIX}card-A.js`)).toMatchObject({
      name: 'card-A.js',
      urlDir: 'mcp-app/assets',
    });
    expect(assetLocation('index-A.js')).toMatchObject({
      name: 'index-A.js',
      urlDir: 'assets',
    });
  });

  it('carries card page assets forward like any other', () => {
    const previous = {
      builds: [
        {
          id: 'old',
          deployedAt: ago(1000),
          files: [`${MCP_PREFIX}card-OLD.js`],
        },
      ],
    };
    const { toFetch } = planCarryForward(
      previous,
      { id: 'new', files: [`${MCP_PREFIX}card-NEW.js`] },
      NOW
    );
    expect(toFetch).toEqual([`${MCP_PREFIX}card-OLD.js`]);
  });
});

describe('copySavedAsset', () => {
  let root: string;
  let saved: string;
  let dist: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'carry-'));
    saved = path.join(root, 'saved');
    dist = path.join(root, 'dist');
    mkdirSync(path.join(saved, 'assets'), { recursive: true });
    mkdirSync(path.join(saved, 'mcp-app', 'assets'), { recursive: true });
    writeFileSync(path.join(saved, 'assets', 'a-1.js'), 'app');
    writeFileSync(path.join(saved, 'mcp-app', 'assets', 'm-1.js'), 'mcp');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('copies app and mcp assets to where the site serves them', () => {
    expect(copySavedAsset(saved, dist, 'a-1.js')).toBe(true);
    expect(copySavedAsset(saved, dist, `${MCP_PREFIX}m-1.js`)).toBe(true);
    expect(readFileSync(path.join(dist, 'assets', 'a-1.js'), 'utf8')).toBe(
      'app'
    );
    expect(
      readFileSync(path.join(dist, 'mcp-app', 'assets', 'm-1.js'), 'utf8')
    ).toBe('mcp');
  });

  it('leaves a file the saved copy lacks to be downloaded', () => {
    expect(copySavedAsset(saved, dist, 'gone.js')).toBe(false);
    expect(copySavedAsset(undefined, dist, 'a-1.js')).toBe(false);
    expect(existsSync(dist)).toBe(false);
  });
});

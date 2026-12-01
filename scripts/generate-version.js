import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { loadChangelog } from './changelogFragments.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Use stable version in development to avoid false positive update notifications
const isDev =
  process.env.NODE_ENV === 'development' ||
  process.env.npm_lifecycle_event === 'dev';

const publicDir = path.resolve(__dirname, '../public');

// Try to derive the release id from the curated changelog (with changelog.d/ fragments) so the toast,
// the served version, and the modal all show the same value. Fall back to
// a timestamp if the changelog is missing or empty.
const readLatestChangelogVersion = () => {
  try {
    if (!fs.existsSync(path.join(publicDir, 'changelog.json'))) return null;
    const first = loadChangelog(path.resolve(__dirname, '..')).entries[0]
      ?.version;
    return typeof first === 'string' && first.length > 0 ? first : null;
  } catch (error) {
    console.warn(
      'Could not read changelog.json, falling back to timestamp:',
      error.message
    );
    return null;
  }
};

// `version` is the curated release id (drives the What's New modal), so it only
// moves when a changelog entry is added. `buildId` tracks the deployed commit,
// so the reload prompt fires on every deploy without needing a changelog entry.
const readBuildId = () => {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 12);
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
};

// A must-reload release bumps config/minBuild.json; tabs built below the served value reload (docs/DEV_WORKFLOW.md).
const readMinBuild = () => {
  try {
    const raw = fs.readFileSync(
      path.resolve(__dirname, '../config/minBuild.json'),
      'utf8'
    );
    const value = JSON.parse(raw).minBuild;
    return Number.isInteger(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
};

const timestamp = new Date().getTime().toString();
const version = isDev ? 'dev' : (readLatestChangelogVersion() ?? timestamp);
const buildDate = isDev ? 'dev' : new Date().toISOString();
const buildId = isDev ? 'dev' : (readBuildId() ?? timestamp);

const versionInfo = {
  version,
  buildDate,
  buildId,
  minBuild: readMinBuild(),
};

try {
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  // Ensure public/.gitignore exists and includes version.json
  const publicGitignorePath = path.join(publicDir, '.gitignore');
  if (!fs.existsSync(publicGitignorePath)) {
    fs.writeFileSync(publicGitignorePath, 'version.json\n');
    console.log('Created public/.gitignore with version.json');
  } else {
    // Check if version.json is in the ignore file
    const content = fs.readFileSync(publicGitignorePath, 'utf8');
    const hasVersionIgnore = content
      .split('\n')
      .map((line) => line.trim())
      .includes('version.json');

    if (!hasVersionIgnore) {
      const prefix = content.endsWith('\n') || content.length === 0 ? '' : '\n';
      fs.appendFileSync(publicGitignorePath, `${prefix}version.json\n`);
      console.log('Added version.json to public/.gitignore');
    }
  }

  fs.writeFileSync(
    path.join(publicDir, 'version.json'),
    JSON.stringify(versionInfo, null, 2)
  );

  console.log(`Generated version.json: ${versionInfo.version}`);
} catch (error) {
  console.error('Failed to generate version.json:', error);
  process.exit(1);
}

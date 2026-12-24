import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

const DIST = process.argv[2] ?? 'dist';
const KB = 1000;
export const BUDGETS = {
  initialGzipBytes: 500 * KB,
  dashboardViewRawBytes: 500 * KB,
};

export const STUDENT_ENTRY_CHUNKS = [
  'StudentApp',
  'QuizStudentApp',
  'NextUpStudentApp',
  'VideoActivityStudentApp',
  'StudentSpikeRoute',
  'ActivityWallStudentApp',
  'ActivityWallGalleryView',
  'PollVoteApp',
  'MiniAppStudentApp',
  'GuidedLearningStudentApp',
  'FlashcardAssignmentPage',
  'PublicFlashcardsPage',
  'StudentLoginPage',
  'MyAssignmentsPage',
  'ProjectStudentPage',
  'WritingAssignmentPage',
  'FamilyPage',
  'LtiLaunchPage',
];

const isTourAnchorRegistryChunk = (f) => /^tourAnchors-.*\.js$/.test(f);

export function staticImports(source) {
  return [
    ...new Set(
      [
        ...source.matchAll(
          /(?:^|[;\n}])\s*(?:import|export)\s*(?:[^'"();]*?from\s*)?["']\.\/([^"']+\.js)["']/g
        ),
      ].map((m) => m[1])
    ),
  ];
}

export function staticClosure(roots, importsOf) {
  const seen = new Set(roots);
  const queue = [...roots];
  while (queue.length) {
    for (const dep of importsOf(queue.shift())) {
      if (!seen.has(dep)) {
        seen.add(dep);
        queue.push(dep);
      }
    }
  }
  return seen;
}

export function studentRegistryProblems(files, importsOf, initial) {
  const problems = [];
  if (!files.some(isTourAnchorRegistryChunk))
    problems.push(
      'No tourAnchors chunk found in dist/assets, so the tour anchor registry may have been merged into another chunk'
    );
  const roots = [{ name: 'first load', chunks: initial }];
  for (const name of STUDENT_ENTRY_CHUNKS) {
    const chunks = files.filter((f) => f.startsWith(`${name}-`));
    if (chunks.length === 0)
      problems.push(
        `No ${name} chunk found in dist/assets; update STUDENT_ENTRY_CHUNKS in scripts/checkBundleSize.mjs`
      );
    else roots.push({ name, chunks });
  }
  for (const { name, chunks } of roots) {
    const leaked = [...staticClosure(chunks, importsOf)].filter(
      isTourAnchorRegistryChunk
    );
    if (leaked.length)
      problems.push(
        `${name} loads the tour anchor registry (${leaked.join(', ')}); student code may use tourAttr and its siblings but not TOUR_ANCHORS or the lookups that read it`
      );
  }
  return problems;
}

export function initialScripts(html) {
  return [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map(
    (m) => m[1]
  );
}

export function dashboardViewChunks(files) {
  return files.filter((f) => /^DashboardView-.*\.js$/.test(f));
}

export function checkBundle(dist) {
  const html = readFileSync(path.join(dist, 'index.html'), 'utf8');
  const scripts = initialScripts(html);
  const problems = [];
  if (scripts.length === 0)
    problems.push('index.html lists no startup scripts');
  const initialGzip = scripts.reduce(
    (sum, f) => sum + gzipSync(readFileSync(path.join(dist, f))).length,
    0
  );
  if (initialGzip > BUDGETS.initialGzipBytes) {
    problems.push(
      `First-load JS is ${Math.round(initialGzip / KB)} kB gzip, over the ${BUDGETS.initialGzipBytes / KB} kB budget; raise BUDGETS.initialGzipBytes in scripts/checkBundleSize.mjs in this PR if the growth is intended`
    );
  }
  const assets = readdirSync(path.join(dist, 'assets'));
  problems.push(
    ...studentRegistryProblems(
      assets.filter((f) => f.endsWith('.js')),
      (f) =>
        assets.includes(f)
          ? staticImports(readFileSync(path.join(dist, 'assets', f), 'utf8'))
          : [],
      scripts.map((f) => f.replace(/^assets\//, ''))
    )
  );
  const dvFiles = dashboardViewChunks(assets);
  if (dvFiles.length === 0)
    problems.push('No DashboardView chunk found in dist/assets');
  else {
    const size = dvFiles.reduce(
      (sum, f) => sum + readFileSync(path.join(dist, 'assets', f)).length,
      0
    );
    if (size > BUDGETS.dashboardViewRawBytes) {
      problems.push(
        `DashboardView chunks (${dvFiles.join(', ')}) are ${Math.round(size / KB)} kB, over the ${BUDGETS.dashboardViewRawBytes / KB} kB budget; raise BUDGETS.dashboardViewRawBytes in scripts/checkBundleSize.mjs in this PR if the growth is intended`
      );
    }
  }
  return { initialGzip, problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { initialGzip, problems } = checkBundle(DIST);
  console.log(`First-load JS: ${Math.round(initialGzip / KB)} kB gzip`);
  if (problems.length) {
    for (const p of problems) console.error(`::error::${p}`);
    process.exit(1);
  }
}

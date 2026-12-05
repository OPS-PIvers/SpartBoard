// server.fs.deny for the dev server: Vite's defaults plus local credentials and production data exports.
// Vite 8's defaults (setting the option replaces them); `*([. ])` also catches Windows trailing-dot and trailing-space aliases.
export const VITE_DEFAULT_DENY = [
  '.env*([. ])',
  '.env.*',
  '*.{crt,pem,key,p12,pfx,cer,der}*([. ])',
  '.npmrc*([. ])',
  '.yarnrc.yml*([. ])',
  '**/.git*([. ])/**',
];

// Matched by file name anywhere; a trailing `*` also catches Windows trailing-dot and trailing-space aliases.
const DENIED_FILE_NAMES = [
  '*service-account*',
  '*serviceAccount*',
  '*adminsdk*',
  'gha-creds-*',
  '*.key',
  'stamp-vouched-*.json*',
  'org-seed.json*',
  'settings.local.json*',
];

// Repo-root folders that hold production data; anchored to the root so same-named source folders still load.
export const DENIED_ROOT_DIRS = [
  'scripts/output',
  'Data',
  'Quizzes',
  'Dashboards',
  '.tmp.driveupload',
];

const escapeGlob = (s: string) => s.replace(/[*?[\]{}()!+@]/g, (c) => `[${c}]`);

export function devServerFsDeny(root: string): string[] {
  const base = escapeGlob(root.split('\\').join('/').replace(/\/+$/, ''));
  return [
    ...VITE_DEFAULT_DENY,
    ...DENIED_FILE_NAMES,
    ...DENIED_ROOT_DIRS.flatMap((dir) => {
      const anchored = `${base}/${dir
        .split('/')
        .map((seg) => `${escapeGlob(seg)}*([. ])`)
        .join('/')}`;
      return [anchored, `${anchored}/**`];
    }),
  ];
}

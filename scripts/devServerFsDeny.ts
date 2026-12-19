export const VITE_DEFAULT_DENY = [
  '.env*([. ])',
  '.env.*',
  '*.{crt,pem,key,p12,pfx,cer,der}*([. ])',
  '.npmrc*([. ])',
  '.yarnrc.yml*([. ])',
  '**/.git*([. ])/**',
];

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

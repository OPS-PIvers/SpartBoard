const CODE_TITLES: Record<string, string> = {
  'permission-denied': 'Access was refused',
  unauthenticated: 'Signed out',
  unavailable: 'Could not reach the server',
  'deadline-exceeded': 'The server took too long',
  'resource-exhausted': 'Too many requests',
  'not-found': 'Item was missing',
  internal: 'The server failed',
};

const SCOPE_TITLES: Record<string, string> = {
  'widget-stopped-working': 'A widget stopped working',
  'Uncaught.network': 'Could not reach the server',
};

const PAGE_NAMES: Record<string, string> = {
  '/': 'boards',
  '/quiz': 'the quiz page',
  '/activity': 'the video activity page',
  '/guided-learning': 'the Guided Learning page',
  '/flashcards': 'the flashcards page',
  '/miniapp': 'the mini app page',
  '/writing': 'the writing page',
  '/activity-wall': 'the Activity Wall page',
  '/my-assignments': 'the student home page',
  '/library': 'the Library',
  '/gradebook': 'the Gradebook',
  '/analysis': 'Analysis',
  '/subs': 'the substitute page',
};

export const errorTitle = (scope: string, code: string): string =>
  SCOPE_TITLES[scope] ??
  CODE_TITLES[code.split('/').at(-1) ?? code] ??
  'Something broke on the page';

export const pageName = (page: string): string => PAGE_NAMES[page] ?? page;

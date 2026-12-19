declare const __SPART_ORIGINS__: readonly string[] | undefined;

export const appOrigin = (): string =>
  (typeof __SPART_ORIGINS__ !== 'undefined' && __SPART_ORIGINS__[0]) ||
  'https://spartboard.web.app';

export const publicTourLink = (token: string): string =>
  `${appOrigin()}/tour-steps/${token}`;

export const webToursUrl = (setId?: string, origin = appOrigin()): string => {
  const url = new URL('/web-tours', origin);
  if (setId) url.searchParams.set('edit-web-tour', setId);
  return url.toString();
};

const BOARD_PATH =
  /^\/(?:(?:plc|gradebook|caseload|getting-started)(?:\/.*)?)?$/;

export const isBoardTabPath = (pathname: string): boolean =>
  BOARD_PATH.test(pathname);

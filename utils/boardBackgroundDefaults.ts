import { doc, getDoc } from 'firebase/firestore';
import { db, isAuthBypass, isConfigured } from '@/config/firebase';
import { DEFAULT_BOARD_BACKGROUND } from '@/functions/src/shared/backgrounds';
import { logError } from '@/utils/logError';

export const BOARD_BACKGROUNDS_SETTINGS_DOC = 'board_backgrounds';

export interface BoardBackgroundDefaults {
  district?: string;
  buildings: Record<string, string>;
}

export const EMPTY_BOARD_BACKGROUND_DEFAULTS: BoardBackgroundDefaults = {
  buildings: {},
};

const isBackground = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= 2000;

export function normalizeBoardBackgroundDefaults(
  raw: unknown
): BoardBackgroundDefaults {
  if (!raw || typeof raw !== 'object') return EMPTY_BOARD_BACKGROUND_DEFAULTS;
  const { district, buildings } = raw as Record<string, unknown>;
  return {
    ...(isBackground(district) ? { district } : {}),
    buildings:
      buildings && typeof buildings === 'object'
        ? Object.fromEntries(
            Object.entries(buildings).filter(
              (entry): entry is [string, string] => isBackground(entry[1])
            )
          )
        : {},
  };
}

export const defaultBackgroundFor = (
  defaults: BoardBackgroundDefaults,
  buildingIds: readonly string[]
): string => {
  const building = buildingIds.find((id) => defaults.buildings[id]);
  return (
    (building ? defaults.buildings[building] : undefined) ??
    defaults.district ??
    DEFAULT_BOARD_BACKGROUND
  );
};

let loaded: Promise<BoardBackgroundDefaults> | null = null;

export function loadBoardBackgroundDefaults(): Promise<BoardBackgroundDefaults> {
  if (isAuthBypass || !isConfigured)
    return Promise.resolve(EMPTY_BOARD_BACKGROUND_DEFAULTS);
  loaded ??= getDoc(doc(db, 'admin_settings', BOARD_BACKGROUNDS_SETTINGS_DOC))
    .then((snap) => normalizeBoardBackgroundDefaults(snap.data()))
    .catch((err: unknown) => {
      logError('loadBoardBackgroundDefaults', err);
      loaded = null;
      return EMPTY_BOARD_BACKGROUND_DEFAULTS;
    });
  return loaded;
}

export const forgetBoardBackgroundDefaults = (): void => {
  loaded = null;
};

export const FRESH_BOARD_MS = 10 * 60 * 1000;

export const firstBoardOnDefault = <
  B extends {
    id: string;
    background: string;
    createdAt: number;
    settings?: { backgroundFromApp?: boolean };
  },
>(
  boards: readonly B[],
  appSet: readonly string[] = []
): B | null => {
  const first = [...boards].sort((a, b) => a.createdAt - b.createdAt)[0];
  return first?.settings?.backgroundFromApp &&
    (first.background === DEFAULT_BOARD_BACKGROUND ||
      appSet.includes(first.background))
    ? first
    : null;
};

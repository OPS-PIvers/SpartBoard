import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

type LocaleFile = typeof en;

const NON_EN = [
  { code: 'de', locale: de as unknown as LocaleFile },
  { code: 'es', locale: es as unknown as LocaleFile },
  { code: 'fr', locale: fr as unknown as LocaleFile },
];

const DOCK_LIVE_KEYS = [
  'liveSession',
  'viewLiveSession',
  'noAppsSelected',
] as const;

const BOARD_NAV_KEYS = [
  'manageAllBoards',
  'pinned',
  'selectCollection',
] as const;

describe('EN locale — baseline', () => {
  it('has all required dock live-session keys', () => {
    for (const key of DOCK_LIVE_KEYS) {
      expect(en.dock, `en.dock.${key} missing from EN baseline`).toHaveProperty(
        key
      );
    }
  });

  it('has all required boardNav navigation keys', () => {
    for (const key of BOARD_NAV_KEYS) {
      expect(
        en.boardNav,
        `en.boardNav.${key} missing from EN baseline`
      ).toHaveProperty(key);
    }
  });

  it('has sidebar.nav.whatsNewSrAnnouncement', () => {
    expect(en.sidebar.nav).toHaveProperty('whatsNewSrAnnouncement');
  });
});

describe.each(NON_EN)(
  '$code locale — dock, boardNav, and sidebar.nav parity with EN',
  ({ code, locale }) => {
    it(`${code}: has all dock live-session keys`, () => {
      const dock = (locale as Record<string, unknown>).dock as
        Record<string, unknown> | undefined;
      for (const key of DOCK_LIVE_KEYS) {
        expect(dock, `${code}.dock.${key} is missing`).toHaveProperty(key);
      }
    });

    it(`${code}: has all boardNav navigation keys`, () => {
      const boardNav = (locale as Record<string, unknown>).boardNav as
        Record<string, unknown> | undefined;
      for (const key of BOARD_NAV_KEYS) {
        expect(boardNav, `${code}.boardNav.${key} is missing`).toHaveProperty(
          key
        );
      }
    });

    it(`${code}: has sidebar.nav.whatsNewSrAnnouncement`, () => {
      const nav = (
        (locale as Record<string, unknown>).sidebar as
          Record<string, unknown> | undefined
      )?.nav as Record<string, unknown> | undefined;
      expect(
        nav,
        `${code}.sidebar.nav.whatsNewSrAnnouncement is missing`
      ).toHaveProperty('whatsNewSrAnnouncement');
    });
  }
);

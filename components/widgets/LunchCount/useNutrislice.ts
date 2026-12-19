import { useState, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LunchCountConfig,
  LunchMenuDay,
  LunchMenuItem,
  WidgetData,
} from '@/types';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { toLunchCountSchoolSite } from '@/config/buildings';
import { logError } from '@/utils/logError';

interface UseNutrisliceProps {
  widgetId: string;
  config: LunchCountConfig;
  updateWidget: (id: string, updates: Partial<WidgetData>) => void;
  addToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

interface NutrisliceFood {
  name?: string;
  image_url?: string;
}

interface NutrisliceMenuItem {
  is_section_title?: boolean;
  section_name?: string;
  food?: NutrisliceFood;
  text?: string;
}

interface NutrisliceDay {
  date: string;
  menu_items?: NutrisliceMenuItem[];
}

interface NutrisliceWeek {
  days?: NutrisliceDay[];
}

interface StoredLunchMenu {
  days?: Record<string, NutrisliceMenuItem[]>;
}

const ALT_MEAL_SECTION_PATTERNS = [
  'bento',
  'alternative',
  'alt',
  'pb-jammin',
  'pb jammin',
];

const isAltMealSectionName = (name: string | undefined): boolean => {
  if (!name) return false;
  const lower = name.toLowerCase();
  return ALT_MEAL_SECTION_PATTERNS.some((p) => lower.includes(p));
};

const itemDisplayName = (item: NutrisliceMenuItem): string =>
  (item.food?.name ?? item.text ?? '').trim();

const isHeadingLine = (item: NutrisliceMenuItem): boolean =>
  !item.food?.name && itemDisplayName(item).endsWith(':');

const toMenuItem = (
  item: NutrisliceMenuItem,
  fallbackName: string
): LunchMenuItem => ({
  name: itemDisplayName(item) || fallbackName,
  imageUrl: item.food?.image_url,
});

const isLegacyCachedMenu = (
  cachedMenu: LunchCountConfig['cachedMenu']
): boolean => {
  if (!cachedMenu) return false;
  const legacy = cachedMenu as unknown as {
    hotLunch?: unknown;
    bentoBox?: unknown;
  };
  return (
    typeof legacy.hotLunch === 'string' || typeof legacy.bentoBox === 'string'
  );
};

const buildEmptyMenu = (
  noHotLunch: string,
  noBentoBox: string,
  isoDate: string
): LunchMenuDay => ({
  hotLunch: { name: noHotLunch },
  hotLunchSides: [],
  bentoBox: { name: noBentoBox },
  date: isoDate,
});

export const useNutrislice = ({
  widgetId,
  config,
  updateWidget,
  addToast,
}: UseNutrisliceProps) => {
  const { t } = useTranslation();
  const [isSyncing, setIsSyncing] = useState(false);
  const configRef = useRef(config);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  const fetchNutrislice = useCallback(async () => {
    if (configRef.current.isManualMode || isSyncing) return;
    setIsSyncing(true);
    updateWidget(widgetId, {
      config: { syncError: null },
    });

    try {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const schoolSite =
        toLunchCountSchoolSite(configRef.current.schoolSite ?? '') ??
        'schumann-elementary';

      const snap = await getDoc(doc(db, 'lunch_menus', schoolSite));
      const storedDays = snap.exists()
        ? ((snap.data() as StoredLunchMenu).days ?? {})
        : {};
      const data: NutrisliceWeek = {
        days: Object.entries(storedDays).map(([date, menu_items]) => ({
          date,
          menu_items,
        })),
      };

      const noHotLunch = t('widgets.lunchCount.noHotLunch');
      const noBentoBox = t('widgets.lunchCount.noBentoBox');

      let hotLunch: LunchMenuItem = { name: noHotLunch };
      const hotLunchSides: LunchMenuItem[] = [];
      let bentoBox: LunchMenuItem = { name: noBentoBox };

      if (data && data.days) {
        const todayStr = `${year}-${month}-${day}`;
        const dayData = data.days.find((d) => d.date === todayStr);

        if (dayData && dayData.menu_items) {
          const items = dayData.menu_items;

          let currentSection: string | undefined;
          let entreeIndex = -1;
          let bentoIndexBySection = -1;
          let bentoIndexByName = -1;
          let sawAltMealSection = false;
          const sectionForIndex: (string | undefined)[] = [];

          items.forEach((item, idx) => {
            if (item.is_section_title) {
              currentSection = item.section_name ?? item.text ?? currentSection;
              sectionForIndex[idx] = currentSection;
              if (isAltMealSectionName(currentSection)) {
                sawAltMealSection = true;
              }
              return;
            }
            sectionForIndex[idx] = item.section_name ?? currentSection;
            if (isHeadingLine(item)) return;

            const sectionName = sectionForIndex[idx]?.toLowerCase() ?? '';
            const itemName = itemDisplayName(item).toLowerCase();

            if (
              entreeIndex === -1 &&
              (sectionName.includes('entree') || sectionName.includes('main'))
            ) {
              entreeIndex = idx;
            }

            if (
              bentoIndexBySection === -1 &&
              isAltMealSectionName(sectionForIndex[idx])
            ) {
              bentoIndexBySection = idx;
            }

            if (bentoIndexByName === -1 && itemName.includes('bento')) {
              bentoIndexByName = idx;
            }
          });

          const bentoIndex =
            bentoIndexBySection >= 0
              ? bentoIndexBySection
              : sawAltMealSection
                ? -1
                : bentoIndexByName;

          if (entreeIndex === -1 || entreeIndex === bentoIndex) {
            entreeIndex = items.findIndex(
              (i, idx) =>
                !i.is_section_title &&
                !isHeadingLine(i) &&
                itemDisplayName(i) &&
                idx !== bentoIndex &&
                !isAltMealSectionName(sectionForIndex[idx])
            );
          }

          if (entreeIndex >= 0) {
            hotLunch = toMenuItem(items[entreeIndex], noHotLunch);

            for (let idx = entreeIndex + 1; idx < items.length; idx++) {
              const item = items[idx];
              if (item.is_section_title) {
                if (isAltMealSectionName(item.section_name ?? item.text)) {
                  break;
                }
                continue;
              }
              if (idx === bentoIndex) break;
              if (isAltMealSectionName(sectionForIndex[idx])) break;
              if (isHeadingLine(item)) continue;
              const name = itemDisplayName(item);
              if (!name) continue;
              hotLunchSides.push(toMenuItem(item, name));
            }
          }

          if (bentoIndex >= 0) {
            bentoBox = toMenuItem(items[bentoIndex], noBentoBox);
          }
        }
      }

      const newMenu: LunchMenuDay = {
        hotLunch,
        hotLunchSides,
        bentoBox,
        date: now.toISOString(),
      };

      updateWidget(widgetId, {
        config: {
          cachedMenu: newMenu,
          lastSyncDate: now.toISOString(),
          syncError: null,
        },
      });
      addToast(t('widgets.lunchCount.syncSuccess'), 'success');
    } catch (err) {
      logError('useNutrislice.fetchNutrislice', err, { widgetId });

      const stamp = new Date().toISOString();

      const wasLegacy = isLegacyCachedMenu(configRef.current.cachedMenu);
      updateWidget(widgetId, {
        config: {
          ...(wasLegacy
            ? {
                cachedMenu: buildEmptyMenu(
                  t('widgets.lunchCount.noHotLunch'),
                  t('widgets.lunchCount.noBentoBox'),
                  stamp
                ),
              }
            : {}),
          syncError: 'E-SYNC-404',
          lastSyncDate: stamp,
        },
      });
      addToast(t('widgets.lunchCount.syncError'), 'error');
    } finally {
      setIsSyncing(false);
    }
  }, [widgetId, updateWidget, addToast, isSyncing, t]);

  const hasLegacyShape = isLegacyCachedMenu(config.cachedMenu);
  const needsRetry = !!config.syncError || !config.cachedMenu;
  const checkedOnMountRef = useRef(false);

  const [todayKey, setTodayKey] = useState(() => new Date().toDateString());
  useEffect(() => {
    const id = setInterval(
      () => setTodayKey(new Date().toDateString()),
      60_000
    );
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (isSyncing) return;

    if (!checkedOnMountRef.current) {
      checkedOnMountRef.current = true;
      if (needsRetry) {
        void fetchNutrislice();
        return;
      }
    }

    const lastSyncDate = config.lastSyncDate
      ? new Date(config.lastSyncDate)
      : null;
    const isSyncedToday =
      lastSyncDate && lastSyncDate.toDateString() === todayKey;

    if (!isSyncedToday || hasLegacyShape) {
      void fetchNutrislice();
    }
  }, [
    fetchNutrislice,
    config.lastSyncDate,
    isSyncing,
    hasLegacyShape,
    needsRetry,
    todayKey,
  ]);

  return { isSyncing, fetchNutrislice };
};

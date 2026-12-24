import {
  Dashboard,
  DrawingConfig,
  WidgetConfig,
  WidgetData,
  WidgetType,
  TextConfig,
  PollConfig,
  PollOption,
} from '@/types';
import { sanitizeHtml } from './security';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { migrateDrawingConfig } from './migrateDrawingConfig';
import { uniqueSeededId } from './uniqueSeededId';

const MIN_WIDGET_DIMENSION_PX = 30;

interface LegacyConfig {
  duration?: number;
}

const fixDimensions = (widget: WidgetData): WidgetData => {
  if (
    widget.w >= MIN_WIDGET_DIMENSION_PX &&
    widget.h >= MIN_WIDGET_DIMENSION_PX
  ) {
    return widget;
  }
  const defaults = WIDGET_DEFAULTS[widget.type];
  const defaultW = defaults?.w ?? 0;
  const defaultH = defaults?.h ?? 0;
  return {
    ...widget,
    w:
      widget.w < MIN_WIDGET_DIMENSION_PX
        ? defaultW >= MIN_WIDGET_DIMENSION_PX
          ? defaultW
          : 300
        : widget.w,
    h:
      widget.h < MIN_WIDGET_DIMENSION_PX
        ? defaultH >= MIN_WIDGET_DIMENSION_PX
          ? defaultH
          : 300
        : widget.h,
  };
};

const withOptionIds = (
  options: PollOption[],
  idPrefix: string
): PollOption[] => {
  const taken = new Set(options.flatMap((opt) => (opt.id ? [opt.id] : [])));
  return options.map((opt, optionIndex) => ({
    ...opt,
    id: opt.id || uniqueSeededId(`${idPrefix}-opt-${optionIndex}`, taken),
  }));
};

const applyLegacyRewrites = (widget: WidgetData): WidgetData => {
  const w = fixDimensions(widget);
  const type = w.type as string;

  if (type === 'text') {
    const config = w.config as TextConfig;
    if (config.content) {
      return {
        ...w,
        config: {
          ...config,
          content: sanitizeHtml(config.content),
        },
      };
    }
  }

  if (type === 'timer' || type === 'stopwatch') {
    const isTimer = type === 'timer';
    const oldConfig = w.config as LegacyConfig;

    return {
      ...w,
      type: 'time-tool',
      config: {
        mode: isTimer ? 'timer' : 'stopwatch',
        visualType: 'digital',
        duration: isTimer ? (oldConfig.duration ?? 600) : 0,
        elapsedTime: isTimer ? (oldConfig.duration ?? 600) : 0,
        isRunning: false,
        selectedSound: 'Gong',
        themeColor: '#2d3f89', // brand-blue-primary
        glow: false,
        fontFamily: 'font-sans',
        clockStyle: 'modern',
      },
    };
  }

  if (type === 'workSymbols') {
    return {
      ...w,
      type: 'expectations',
    };
  }

  if (type === 'drawing') {
    const raw = w.config as DrawingConfig;
    const migrated = migrateDrawingConfig(raw, w.id);
    const hadLegacyPaths = Array.isArray(raw?.paths);
    const hadLegacyMode = typeof raw?.mode === 'string';
    const hadLegacyObjects =
      !Array.isArray(raw?.pages) && Array.isArray(raw?.objects);
    const lacksPages = !Array.isArray(raw?.pages) || raw.pages.length === 0;
    if (hadLegacyPaths || hadLegacyMode || hadLegacyObjects || lacksPages) {
      return { ...w, config: migrated };
    }
  }

  if (type === 'poll') {
    const pollConfig = w.config as PollConfig;
    const questions = pollConfig.questions;
    if (Array.isArray(questions)) {
      const needsIds = questions.some(
        (q) => !q.id || q.options.some((opt: PollOption) => !opt.id)
      );
      if (needsIds) {
        const takenQuestionIds = new Set(
          questions.flatMap((q) => (q.id ? [q.id] : []))
        );
        return {
          ...w,
          config: {
            ...pollConfig,
            questions: questions.map((q, questionIndex) => {
              const questionId =
                q.id ||
                uniqueSeededId(`${w.id}-q-${questionIndex}`, takenQuestionIds);
              return {
                ...q,
                id: questionId,
                options: withOptionIds(q.options, questionId),
              };
            }),
          },
        };
      }
      return w;
    }
    const options = pollConfig.options ?? [];
    const needsMigration = options.some((opt: PollOption) => !opt.id);
    if (needsMigration) {
      return {
        ...w,
        config: {
          ...pollConfig,
          options: withOptionIds(options, w.id),
        },
      };
    }
  }

  return w;
};

export type ConfigMigrationStep = (config: WidgetConfig) => WidgetConfig;

export const WIDGET_CONFIG_MIGRATIONS: Partial<
  Record<WidgetType, ConfigMigrationStep[]>
> = {};

export const targetConfigVersion = (type: WidgetType): number =>
  WIDGET_CONFIG_MIGRATIONS[type]?.length ?? 0;

export const renameKeyStep =
  (oldKey: string, newKey: string): ConfigMigrationStep =>
  (config) => {
    const c = config as Record<string, unknown>;
    if (!(oldKey in c) || c[newKey] !== undefined) return config;
    return { ...c, [newKey]: c[oldKey] };
  };

export const deleteKeyStep =
  (oldKey: string, newKey: string): ConfigMigrationStep =>
  (config) => {
    const c = config as Record<string, unknown>;
    if (!(oldKey in c)) return config;
    const next = { ...c };
    if (next[newKey] === undefined) next[newKey] = next[oldKey];
    delete next[oldKey];
    return next;
  };

export const migrateWidget = (widget: WidgetData): WidgetData => {
  const rewritten = applyLegacyRewrites(widget);
  const target = targetConfigVersion(rewritten.type);
  const from = rewritten.configVersion ?? 0;
  if (rewritten.configVersion === target) return rewritten;
  if (from > target) return rewritten;
  const steps = WIDGET_CONFIG_MIGRATIONS[rewritten.type] ?? [];
  let config = rewritten.config;
  for (let v = from; v < target; v += 1) config = steps[v](config);
  return { ...rewritten, config, configVersion: target };
};

export const normalizeFlipped = (widgets: WidgetData[]): WidgetData[] => {
  const flipped = widgets.filter((w) => w.flipped);
  if (flipped.length <= 1) return widgets;
  let keep = flipped[0];
  for (const w of flipped) if ((w.z ?? 0) > (keep.z ?? 0)) keep = w;
  return widgets.map((w) =>
    w.flipped && w !== keep ? { ...w, flipped: false } : w
  );
};

export const migrateBoardWidgets = (widgets: WidgetData[]): WidgetData[] =>
  normalizeFlipped(widgets.map(migrateWidget));

export const migrateLocalStorageToFirestore = async (
  _userId: string,
  saveDashboard: (dashboard: Dashboard) => Promise<number | void>
): Promise<number> => {
  const localData = localStorage.getItem('classroom_dashboards');
  if (!localData) return 0;

  try {
    const dashboards = JSON.parse(localData) as Dashboard[];

    await Promise.all(dashboards.map((dashboard) => saveDashboard(dashboard)));

    localStorage.removeItem('classroom_dashboards');

    return dashboards.length;
  } catch (error) {
    console.error('Migration failed:', error);
    throw error;
  }
};

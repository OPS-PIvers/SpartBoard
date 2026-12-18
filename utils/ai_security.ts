import {
  WidgetType,
  WidgetConfig,
  GridPosition,
  WidgetPlacement,
  PollOption,
  MiniAppConfig,
  EmbedConfig,
  TextConfig,
  PollConfig,
  ScoreboardConfig,
  ScoreboardTeam,
  RandomConfig,
} from '@/types';

export const validateGridConfig = (pos: GridPosition): GridPosition | null => {
  if (!pos) return null;
  const col = Number(pos.col);
  const row = Number(pos.row);
  const colSpan = Number(pos.colSpan);
  const rowSpan = Number(pos.rowSpan);

  if (isNaN(col) || isNaN(row) || isNaN(colSpan) || isNaN(rowSpan)) {
    return null;
  }

  const vCol = Math.max(0, Math.min(11, Math.floor(col)));
  const vRow = Math.max(0, Math.min(11, Math.floor(row)));

  const vColSpan = Math.max(1, Math.min(12 - vCol, Math.floor(colSpan)));
  const vRowSpan = Math.max(1, Math.min(12 - vRow, Math.floor(rowSpan)));

  return { col: vCol, row: vRow, colSpan: vColSpan, rowSpan: vRowSpan };
};

const isFiniteNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

export const validatePlacement = (
  placement: WidgetPlacement | undefined
): (Omit<WidgetPlacement, 'aspectRatio'> & { aspectRatio?: number }) | null => {
  if (!placement) return null;
  const { xProp, yProp, wProp, hProp, aspectRatio } = placement;
  if (![xProp, yProp, wProp, hProp].every(isFiniteNumber)) return null;
  const edge = 1 + 1e-6;
  if (wProp <= 0 || hProp <= 0 || wProp > edge || hProp > edge) return null;
  if (
    xProp < -1e-6 ||
    yProp < -1e-6 ||
    xProp + wProp > edge ||
    yProp + hProp > edge
  ) {
    return null;
  }
  const saneAspect =
    isFiniteNumber(aspectRatio) && aspectRatio >= 0.05 && aspectRatio <= 20;
  return {
    xProp,
    yProp,
    wProp,
    hProp,
    ...(saneAspect ? { aspectRatio } : {}),
  };
};

const AI_CONFIG_KEYS: Partial<Record<WidgetType, readonly string[]>> = {
  clock: [
    'format24',
    'showSeconds',
    'fontFamily',
    'clockStyle',
    'themeColor',
    'glow',
    'showTime',
    'showDate',
    'dateColor',
  ],
  'time-tool': [
    'mode',
    'visualType',
    'duration',
    'elapsedTime',
    'selectedSound',
    'themeColor',
    'glow',
    'fontFamily',
    'clockStyle',
  ],
  text: [
    'content',
    'bgColor',
    'fontSize',
    'fontFamily',
    'fontColor',
    'textSizePreset',
    'verticalAlign',
  ],
  checklist: [
    'items',
    'mode',
    'fontFamily',
    'fontColor',
    'cardColor',
    'cardOpacity',
    'textSizePreset',
    'rowStyle',
  ],
  random: [
    'firstNames',
    'lastNames',
    'mode',
    'groupSize',
    'groupingMode',
    'numGroups',
    'lastResult',
    'soundEnabled',
    'remainingStudents',
    'rosterMode',
    'autoStartTimer',
    'visualStyle',
    'rowStyle',
    'cardColor',
    'cardOpacity',
    'fontColor',
  ],
  dice: ['count', 'diceColor', 'dotColor'],
  sound: ['sensitivity', 'visual', 'autoTrafficLight', 'trafficLightThreshold'],
  poll: ['question', 'options'],
  scoreboard: ['teams'],
  countdown: [
    'title',
    'startDate',
    'eventDate',
    'includeWeekends',
    'countToday',
    'viewMode',
    'cardColor',
    'fontColor',
    'eventColor',
  ],
  schedule: [
    'items',
    'cardColor',
    'cardOpacity',
    'fontFamily',
    'fontColor',
    'textSizePreset',
    'rowStyle',
  ],
  instructionalRoutines: ['selectedRoutineId'],
  calendar: ['events'],
  materials: ['selectedItems', 'title'],
  traffic: ['active'],
  expectations: ['voiceLevel', 'workMode', 'interactionMode'],
  qr: ['url', 'showUrl', 'qrColor', 'qrBgColor'],
  embed: ['url', 'zoom', 'refreshInterval', 'autoplay', 'startAtSeconds'],
};

export const sanitizeAIConfig = (
  type: WidgetType,
  config: Partial<WidgetConfig> | undefined
): Partial<WidgetConfig> => {
  if (!config || typeof config !== 'object') return {};

  const allowed = AI_CONFIG_KEYS[type] ?? [];
  const sanitized: Record<string, unknown> = {};
  for (const key of allowed) {
    if (Object.hasOwn(config, key)) {
      sanitized[key] = structuredClone(
        (config as Record<string, unknown>)[key]
      );
    }
  }

  if (type === 'miniApp') {
    const c = sanitized as unknown as Partial<MiniAppConfig>;
    delete c.activeApp;
  }

  if (type === 'miniApp' || type === 'embed') {
    const c = sanitized;
    delete c.html;
  }

  if (type === 'embed' || type === 'qr') {
    const c = sanitized as unknown as Partial<EmbedConfig>;
    if (typeof c.url !== 'string') {
      c.url = '';
    } else {
      const trimmed = c.url.trim();
      if (trimmed === '') {
        c.url = '';
      } else {
        try {
          const url = new URL(trimmed);
          if (!['http:', 'https:'].includes(url.protocol)) {
            c.url = '';
          } else {
            c.url = url.toString();
          }
        } catch {
          c.url = '';
        }
      }
    }
  }

  if (type === 'text') {
    const c = sanitized as unknown as Partial<TextConfig>;
    if (typeof c.content !== 'string') c.content = '';

    const rawFontSize = c.fontSize;
    let numericFontSize: number | null = null;
    if (typeof rawFontSize === 'number' && Number.isFinite(rawFontSize)) {
      numericFontSize = rawFontSize;
    } else if (typeof rawFontSize === 'string') {
      const parsed = parseFloat(rawFontSize);
      if (Number.isFinite(parsed)) {
        numericFontSize = parsed;
      }
    }

    if (numericFontSize !== null) {
      c.fontSize = Math.max(8, Math.min(120, numericFontSize));
    } else {
      delete c.fontSize;
    }
  }

  if (type === 'poll') {
    const c = sanitized as unknown as Partial<PollConfig>;
    if (typeof c.question !== 'string') c.question = '';
    if (Array.isArray(c.options)) {
      c.options = (c.options as unknown[]).map((opt: unknown) => {
        let label = '';
        if (typeof opt === 'string') {
          label = opt;
        } else if (opt && typeof opt === 'object') {
          const o = opt as Record<string, unknown>;
          const rawLabel = o.label;
          if (typeof rawLabel === 'string') {
            label = rawLabel;
          } else if (
            typeof rawLabel === 'number' ||
            typeof rawLabel === 'boolean'
          ) {
            label = String(rawLabel);
          }
        }

        const pollOpt: PollOption = {
          id: crypto.randomUUID(),
          label,
          votes: 0,
        };
        return pollOpt;
      });
    } else if (typeof (c as Record<string, unknown>).options !== 'undefined') {
      delete (c as Record<string, unknown>).options;
    }
  }

  if (type === 'scoreboard') {
    const c = sanitized as unknown as Partial<ScoreboardConfig>;
    if (Array.isArray(c.teams)) {
      c.teams = (c.teams as unknown[]).map((team: unknown, idx: number) => {
        let name = `Team ${idx + 1}`;
        let score = 0;
        let color = undefined;

        if (typeof team === 'string') {
          name = team;
        } else if (team && typeof team === 'object') {
          const t = team as Record<string, unknown>;
          if (typeof t.name === 'string') name = t.name;
          if (typeof t.score === 'number') score = t.score;
          if (typeof t.color === 'string') color = t.color;
        }

        const scoreboardTeam: ScoreboardTeam = {
          id: crypto.randomUUID(),
          name,
          score,
          color,
        };
        return scoreboardTeam;
      });
    } else if (typeof (c as Record<string, unknown>).teams !== 'undefined') {
      delete (c as Record<string, unknown>).teams;
    }
  }

  if (type === 'random') {
    const c = sanitized as unknown as Partial<RandomConfig>;

    if (typeof c.lastResult !== 'undefined') {
      if (typeof c.lastResult === 'string') {
        // Valid string, keep it
      } else if (Array.isArray(c.lastResult)) {
        c.lastResult = c.lastResult.filter((item) => typeof item === 'string');
      } else {
        delete c.lastResult;
      }
    }

    if (typeof c.remainingStudents !== 'undefined') {
      if (!Array.isArray(c.remainingStudents)) {
        delete c.remainingStudents;
      } else {
        c.remainingStudents = c.remainingStudents.filter(
          (item) => typeof item === 'string'
        );
      }
    }
  }

  return sanitized;
};

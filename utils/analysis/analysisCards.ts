// The Analysis card library: which cards exist and the Overview's default layout (ANALYSIS.md D14).

export const ANALYSIS_CARD_IDS = [
  'levels',
  'progress',
  'heatmap',
  'reteach',
  'attention',
  'averages',
  'headline',
  'distribution',
  'missing',
  'explore',
] as const;

export type AnalysisCardId = (typeof ANALYSIS_CARD_IDS)[number];

export interface AnalysisCardLayout {
  order: AnalysisCardId[];
  hidden: AnalysisCardId[];
}

const DEFAULT_HIDDEN: readonly AnalysisCardId[] = [
  'reteach',
  'headline',
  'distribution',
  'missing',
  'explore',
];

export const DEFAULT_ANALYSIS_LAYOUT: AnalysisCardLayout = {
  order: [...ANALYSIS_CARD_IDS],
  hidden: [...DEFAULT_HIDDEN],
};

export const ANALYSIS_CARDS_PROFILE_FIELD = 'analysisCards';

const isCardId = (v: unknown): v is AnalysisCardId =>
  typeof v === 'string' && (ANALYSIS_CARD_IDS as readonly string[]).includes(v);

/** A saved layout; cards added since it was saved take their default place and visibility. */
export function parseAnalysisLayout(raw: unknown): AnalysisCardLayout {
  if (!raw || typeof raw !== 'object') return DEFAULT_ANALYSIS_LAYOUT;
  const r = raw as { order?: unknown; hidden?: unknown };
  const saved = Array.isArray(r.order) ? r.order.filter(isCardId) : [];
  const hiddenSaved = Array.isArray(r.hidden) ? r.hidden.filter(isCardId) : [];
  const order = [...new Set(saved)];
  const added = ANALYSIS_CARD_IDS.filter((id) => !order.includes(id));
  return {
    order: [...order, ...added],
    hidden: [
      ...new Set([
        ...hiddenSaved.filter((id) => order.includes(id)),
        ...added.filter((id) => DEFAULT_HIDDEN.includes(id)),
      ]),
    ],
  };
}

/** Swaps a card with its visible neighbour. */
export function moveCard(
  layout: AnalysisCardLayout,
  visible: readonly AnalysisCardId[],
  id: AnalysisCardId,
  delta: -1 | 1
): AnalysisCardLayout {
  const order = [...layout.order];
  const i = order.indexOf(id);
  const j = order.indexOf(visible[visible.indexOf(id) + delta]);
  if (i < 0 || j < 0) return layout;
  [order[i], order[j]] = [order[j], order[i]];
  return { ...layout, order };
}

export function toggleCard(
  layout: AnalysisCardLayout,
  id: AnalysisCardId
): AnalysisCardLayout {
  return {
    ...layout,
    hidden: layout.hidden.includes(id)
      ? layout.hidden.filter((x) => x !== id)
      : [...layout.hidden, id],
  };
}

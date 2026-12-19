import type {
  ApplicabilityKind,
  CriterionId,
  DimensionId,
  GateId,
  GradeMethod,
  Level,
} from '../types.ts';

export type GradingMode = 'widget' | 'criterion' | 'disagreements';

export type ApplicabilityFacts = Record<ApplicabilityKind, boolean | null>;

export interface DeckShot {
  src: string;
  from: string;
  caption: string;
}

export interface JudgeScore {
  score: Level | null;
  why: string;
}

export interface DeckCard {
  id: string;
  widgetType: string;
  widgetName: string;
  criterionId: CriterionId;
  criterionName: string;
  dimension: DimensionId;
  method: GradeMethod;
  rule: string;
  na: boolean;
  levels: { level: Level; text: string }[];
  measurements: string[];
  scriptLevel: Level | null;
  judge: JudgeScore | null;
  previous: Level | null;
  shots: DeckShot[];
  harness: { label: string; path: string }[];
  exemplarPick: boolean;
  exemplars: { level: Level; widgetType: string; src: string; from: string }[];
}

export interface DeckGate {
  gate: GateId;
  pass: boolean;
  where: string;
}

export interface GradingDeck {
  deckId: string;
  mode: GradingMode;
  rubricVersion: string;
  runId: string;
  createdAt: string;
  harnessOrigin: string;
  gates: Record<string, DeckGate[]>;
  cards: DeckCard[];
}

export interface GradeRow {
  cardId: string;
  level: Level;
  note?: string;
  missed?: string;
  exemplar?: boolean;
  gradedAt: string;
}

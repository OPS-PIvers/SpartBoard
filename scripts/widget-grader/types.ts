export type DimensionId =
  'layout' | 'visual' | 'interaction' | 'config' | 'robustness' | 'ecosystem';

export type CriterionId =
  | 'S1'
  | 'S2'
  | 'S3'
  | 'S4'
  | 'S5'
  | 'S6'
  | 'S7'
  | 'S8'
  | 'I1'
  | 'I2'
  | 'I3'
  | 'I4'
  | 'I5'
  | 'I6'
  | 'I7'
  | 'V1'
  | 'V2'
  | 'V3'
  | 'V4'
  | 'V5'
  | 'V6'
  | 'C1'
  | 'C2'
  | 'C3'
  | 'C4'
  | 'C5'
  | 'C6'
  | 'R1'
  | 'R2'
  | 'R3'
  | 'R4'
  | 'R5'
  | 'E1'
  | 'E2'
  | 'E3';

export type GateId = 'G1' | 'G2' | 'G3' | 'G4';

export type Level = 0 | 1 | 2 | 3 | 4;

export type GradeMethod = 'script' | 'judge' | 'both';

export type ScoreSource = 'script' | 'judge' | 'paul';

export type LetterGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export type FixtureName = 'empty' | 'typical' | 'stress';

export type SizeName =
  | 'envelope-min'
  | 'default'
  | 'large-1400x900'
  | 'maximized-1920x1080'
  | 'widest-aspect'
  | 'tallest-aspect';

export type ApplicabilityKind =
  | 'all'
  | 'scrollableContent'
  | 'hasControls'
  | 'hasSettings'
  | 'animates'
  | 'holdsTeacherContent'
  | 'showsRosterData';

export interface Applicability {
  applies: ApplicabilityKind;
  rule: string;
}

export interface Criterion {
  id: CriterionId;
  name: string;
  applicability: Applicability;
  method: GradeMethod;
  methodNotes: string;
  descriptors: Partial<Record<`${Level}`, string>>;
  thresholds?: Record<string, number | string>;
  banList?: string[];
  budgets?: string[];
  protectedData?: string[];
  proposeOnly?: boolean;
}

export interface Dimension {
  id: DimensionId;
  name: string;
  weight: number;
  criteria: Criterion[];
}

export interface Gate {
  id: GateId;
  name: string;
  method: 'script';
  failsWhen: string;
}

export interface Rubric {
  version: string;
  source: string;
  scale: Record<`${Level}`, string>;
  levelZeroRule: string;
  letterGrades: { letter: LetterGrade; min: number }[];
  gateCap: LetterGrade;
  loopTarget: { minDimensionScore: number; gateFailures: number };
  thresholds: Record<string, number>;
  sizes: SizeName[];
  fixtures: FixtureName[];
  gates: Gate[];
  dimensions: Dimension[];
}

export interface MeasurementSize {
  name: SizeName;
  width: number;
  height: number;
}

export interface Measurement {
  widgetType: string;
  criterionId: CriterionId | null;
  size: MeasurementSize | null;
  fixture: FixtureName | null;
  values: Record<string, number | string | boolean>;
  impliedLevel?: Level | null;
  gate?: GateId;
  pass?: boolean;
}

export interface CriterionEvidence {
  measurements?: Measurement[];
  screenshots?: string[];
  runId?: string;
}

export interface CriterionScore {
  score: Level | null;
  source: ScoreSource;
  candidates?: Partial<Record<ScoreSource, Level | null>>;
  evidence?: CriterionEvidence;
  note?: string;
  rubricVersion: string;
  gradedAt: string;
  stale: boolean;
}

export interface GateResult {
  pass: boolean;
  evidence?: CriterionEvidence;
  gradedAt: string;
}

export interface Scorecard {
  $schema?: string;
  widgetType: string;
  rubricVersion: string;
  gradedAt: string | null;
  stale: boolean;
  criteria: Partial<Record<CriterionId, CriterionScore>>;
  gates: Partial<Record<GateId, GateResult>>;
}

export interface DimensionResult {
  id: DimensionId;
  name: string;
  weight: number;
  score: number | null;
  scored: number;
}

export interface RollupResult {
  dimensions: DimensionResult[];
  weighted: number | null;
  uncappedLetter: LetterGrade | null;
  letter: LetterGrade | null;
  gateFailures: GateId[];
  gateCapped: boolean;
}

import type {
  FinalScore,
  GradebookColumnConfig,
  GradebookKind,
  GradebookMark,
  GradebookSettingsBody,
  GradeIndexRow,
} from '@/utils/gradebook/gradebookCore';

export interface GradebookStudentRef {
  uid: string;
  name: string;
  firstName: string;
}

export interface GradebookColumnRef {
  sessionId: string;
  kind: GradebookKind;
  title: string;
  dueAt: number | null;
  closeAt: number | null;
  config: GradebookColumnConfig | null;
  completionOnly?: boolean;
}

export interface GradebookCellData {
  student: GradebookStudentRef;
  row: GradeIndexRow | null;
  mark: GradebookMark | null;
  final: FinalScore;
}

export interface GradebookPopoverContext {
  rosterId: string;
  settings: GradebookSettingsBody;
  now: number;
}

export type GradebookNotify = (message: string, undo?: () => void) => void;

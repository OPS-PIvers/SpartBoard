import type {
  FinalScore,
  GradebookMark,
  GradebookSettingsBody,
  GradeIndexRow,
} from '@/functions/src/shared/gradebookCore';
import type { GradebookColumn } from '@/utils/gradebook/gradebookModel';

export interface GradebookStudentRef {
  uid: string;
  name: string;
  firstName: string;
}

export interface GradebookColumnRef extends Pick<
  GradebookColumn,
  'sessionId' | 'kind' | 'title' | 'dueAt' | 'closeAt' | 'config'
> {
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

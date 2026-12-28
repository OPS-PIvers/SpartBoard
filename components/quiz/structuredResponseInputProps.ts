import type { QuizPublicQuestion } from '@/types';
import type { ReadAloudItemControls } from './readAloud/useQuizReadAloud';

export interface StructuredResponseInputProps {
  question: QuizPublicQuestion;
  savedAnswer: string | null;
  onChange: (answer: string) => void;
  disabled?: boolean;
  light?: boolean;
  readAloud?: ReadAloudItemControls;
  sideBank?: boolean;
  shuffleSeed?: string;
}

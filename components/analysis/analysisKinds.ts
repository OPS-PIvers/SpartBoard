import { useAuth } from '@/context/useAuth';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import {
  COMPLETION_ONLY_KINDS,
  GRADEBOOK_KINDS,
  type GradebookKind,
} from '@/utils/gradebook/gradebookCore';

const KINDS = GRADEBOOK_KINDS.filter(
  (k) => !COMPLETION_ONLY_KINDS.includes(k)
).map((id) => ({ id, label: GRADEBOOK_KIND_META[id].label }));

/** Activity types the Analysis filter offers; Writing only where the teacher has it. */
export function useAnalysisKinds(): { id: GradebookKind; label: string }[] {
  const writingEnabled = useAuth().canAccessWidget('writing');
  return writingEnabled ? KINDS : KINDS.filter((k) => k.id !== 'writing');
}

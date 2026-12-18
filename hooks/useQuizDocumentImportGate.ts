import { useAuth } from '@/context/useAuth';
import { useQuizDocumentImportSettings } from '@/hooks/useQuizDocumentImportSettings';

export function useQuizDocumentImportGate(): boolean {
  const { canAccessFeature } = useAuth();
  const rollout = useQuizDocumentImportSettings();
  return rollout.enabled && canAccessFeature('quiz-document-import');
}

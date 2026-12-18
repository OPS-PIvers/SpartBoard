import { useAuth } from '@/context/useAuth';

export function useQuizCapabilities() {
  const { canAccessFeature } = useAuth();
  return {
    districtLibraryOn: canAccessFeature('district-library'),
    canUseQuizAi:
      canAccessFeature('gemini-functions') && canAccessFeature('quiz'),
    canImportFromSchoology: canAccessFeature('schoology-quiz-import'),
  };
}

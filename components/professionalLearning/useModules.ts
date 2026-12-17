import { useEffect, useState } from 'react';
import type { LearningRole } from '@/config/professionalLearning';
import type { LearningModule } from '@/config/professionalLearningModules';
import type { LearningPath } from '@/config/professionalLearningPaths';
import { logError } from '@/utils/logError';
import { watchModules } from './data/learningModules';

export interface ModulesState {
  modules: LearningModule[] | null;
  paths: LearningPath[] | null;
  error: boolean;
}

/** Every module and path for a Manager, the author's own for an Author, nothing for anyone else. */
export function useModules(
  role: LearningRole | null,
  email: string | null
): ModulesState {
  const key = role && email ? `${role}:${email}` : null;
  const [state, setState] = useState<{ key: string } & ModulesState>({
    key: '',
    modules: null,
    paths: null,
    error: false,
  });

  useEffect(() => {
    if (!role || !email || !key) return;
    return watchModules(
      role === 'manager' ? { all: true } : { ownerEmail: email },
      ({ modules, paths }) => setState({ key, modules, paths, error: false }),
      (err) => {
        logError('ProfessionalLearning modules', err);
        setState({ key, modules: [], paths: [], error: true });
      }
    );
  }, [role, email, key]);

  if (!key || state.key !== key) {
    return { modules: null, paths: null, error: false };
  }
  return { modules: state.modules, paths: state.paths, error: state.error };
}

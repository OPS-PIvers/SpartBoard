import { useEffect, useState } from 'react';
import type { LearningRole } from '@/config/professionalLearning';
import type { LearningModule } from '@/config/professionalLearningModules';
import { logError } from '@/utils/logError';
import { watchModules } from './data/learningModules';

export interface ModulesState {
  modules: LearningModule[] | null;
  error: boolean;
}

/** Every module for a Manager, the author's own for an Author, nothing for anyone else. */
export function useModules(
  role: LearningRole | null,
  email: string | null
): ModulesState {
  const key = role && email ? `${role}:${email}` : null;
  const [state, setState] = useState<{ key: string } & ModulesState>({
    key: '',
    modules: null,
    error: false,
  });

  useEffect(() => {
    if (!role || !email || !key) return;
    return watchModules(
      role === 'manager' ? { all: true } : { ownerEmail: email },
      (modules) => setState({ key, modules, error: false }),
      (err) => {
        logError('ProfessionalLearning modules', err);
        setState({ key, modules: [], error: true });
      }
    );
  }, [role, email, key]);

  if (!key || state.key !== key) return { modules: null, error: false };
  return { modules: state.modules, error: state.error };
}

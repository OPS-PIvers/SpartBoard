import { createContext } from 'react';
import type { AssignedResponse } from '@/utils/assignedStatus';

export const RunAssignedResponsesFixture = createContext<Record<
  string,
  AssignedResponse[]
> | null>(null);

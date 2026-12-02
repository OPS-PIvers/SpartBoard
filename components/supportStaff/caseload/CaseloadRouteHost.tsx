import React, { useCallback, useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { spaNavigate } from '@/utils/plcPath';
import {
  callableCaseloadRun,
  callableCaseloadSource,
} from '@/utils/supportStaff/caseload';
import { SUPPORT_STAFF_RUN_FEATURE_ID } from '@/utils/supportStaff/contract';
import { CaseloadPage } from './CaseloadPage';

export const CASELOAD_PATH = '/caseload';

/** `/caseload`, mounted over the board inside the teacher shell like the Gradebook. */
export const CaseloadRouteHost: React.FC = () => {
  const { canAccessFeature } = useAuth();
  const close = useCallback(() => spaNavigate('/'), []);
  const enabled = canAccessFeature('support-staff');
  const run = enabled && canAccessFeature(SUPPORT_STAFF_RUN_FEATURE_ID);
  const source = useMemo(
    () =>
      run
        ? { ...callableCaseloadSource, run: callableCaseloadRun }
        : callableCaseloadSource,
    [run]
  );
  return <CaseloadPage source={source} enabled={enabled} onClose={close} />;
};

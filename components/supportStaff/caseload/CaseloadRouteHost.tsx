import React, { useCallback } from 'react';
import { useAuth } from '@/context/useAuth';
import { spaNavigate } from '@/utils/plcPath';
import { callableCaseloadSource } from '@/utils/supportStaff/caseload';
import { CaseloadPage } from './CaseloadPage';

export const CASELOAD_PATH = '/caseload';

/** `/caseload`, mounted over the board inside the teacher shell like the Gradebook. */
export const CaseloadRouteHost: React.FC = () => {
  const { canAccessFeature } = useAuth();
  const close = useCallback(() => spaNavigate('/'), []);
  return (
    <CaseloadPage
      source={callableCaseloadSource}
      enabled={canAccessFeature('support-staff')}
      onClose={close}
    />
  );
};

import React, { useEffect } from 'react';
import { EDIT_WEB_TOUR_PARAM, EDIT_WEB_TOUR_STEP_PARAM } from './tourLinks';

export const WebTourEditorHost: React.FC = () => {
  useEffect(() => {
    const params = new URL(window.location.href).searchParams;
    const setId = params.get(EDIT_WEB_TOUR_PARAM);
    if (!setId) return;
    const stepId = params.get(EDIT_WEB_TOUR_STEP_PARAM);
    const target = new URL('/web-tours', window.location.origin);
    target.searchParams.set(EDIT_WEB_TOUR_PARAM, setId);
    if (stepId) target.searchParams.set(EDIT_WEB_TOUR_STEP_PARAM, stepId);
    window.location.replace(target.toString());
  }, []);
  return null;
};

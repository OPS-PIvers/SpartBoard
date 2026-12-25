import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import { logError } from '@/utils/logError';
import {
  loadLiveTourRunner,
  preloadLiveTourRunner,
} from './liveTourRunnerLoader';
import { readSavedTour } from './tourResume';
import { TOUR_START_EVENT, type TourStartRequest } from './tourState';
import { installTestRunHook } from './tourTestRun';
import { useTourEditTarget } from './editor/tourEditStore';

type Runner = React.ComponentType<{ firstStart?: TourStartRequest | null }>;

interface LiveTourHostProps {
  addToast: DashboardContextValue['addToast'];
  helpOpen: boolean;
}

export const LiveTourHost: React.FC<LiveTourHostProps> = ({
  addToast,
  helpOpen,
}) => {
  const { t } = useTranslation();
  const [LoadedRunner, setLoadedRunner] = useState<Runner | null>(null);
  const [firstStart, setFirstStart] = useState<TourStartRequest | null>(null);
  const heldStart = useRef<TourStartRequest | null>(null);
  const editing = useTourEditTarget() !== null;
  const loaded = LoadedRunner !== null;

  const openRunner = useEffectEvent((asked: boolean) => {
    loadLiveTourRunner().then(
      ({ LiveTourRunner }) => setLoadedRunner(() => LiveTourRunner),
      (err: unknown) => {
        logError('LiveTourHost.load', err);
        heldStart.current = null;
        setFirstStart(null);
        if (asked) addToast(t('tours.unavailable'), 'error');
      }
    );
  });

  useEffect(() => {
    installTestRunHook();
    if (readSavedTour()) openRunner(false);
  }, []);

  useEffect(() => {
    if (helpOpen) preloadLiveTourRunner();
  }, [helpOpen]);

  useEffect(() => {
    if (editing && !loaded) openRunner(true);
  }, [editing, loaded]);

  useEffect(() => {
    if (loaded) return;
    const holdStart = (e: Event) => {
      const req = (e as CustomEvent<TourStartRequest | null>).detail;
      if (!req?.setId || heldStart.current) return;
      heldStart.current = req;
      setFirstStart(req);
      openRunner(true);
    };
    window.addEventListener(TOUR_START_EVENT, holdStart);
    return () => window.removeEventListener(TOUR_START_EVENT, holdStart);
  }, [loaded]);

  return LoadedRunner && <LoadedRunner firstStart={firstStart} />;
};

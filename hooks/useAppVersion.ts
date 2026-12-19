import { useEffect, useState } from 'react';
import minBuildConfig from '@/config/minBuild.json';
import { isBelowMinBuild } from '@/utils/reloadSafety';

declare const __APP_BUILD_ID__: string;

export const OWN_MIN_BUILD = minBuildConfig.minBuild;

interface VersionInfo {
  version: string;
  buildDate: string;
  buildId?: string;
  minBuild?: number;
}

interface VersionState {
  updateAvailable: boolean;
  servedMinBuild: number | null;
}

type Listener = (state: VersionState) => void;

const POST_UPDATE_POLL_MS = 5 * 60_000;

const listeners = new Set<Listener>();
let detected: VersionState = { updateAvailable: false, servedMinBuild: null };
let activeTimeout: ReturnType<typeof setTimeout> | null = null;
let pollingInitialized = false;
let pollIntervalMs = 60000;

const fetchVersion = async (): Promise<VersionInfo | null> => {
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const data = (await response.json()) as VersionInfo;
    return typeof data.buildId === 'string' ? data : null;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return null;
    }
    console.error('Failed to check version', error);
    return null;
  }
};

const schedulePoll = () => {
  if (activeTimeout) clearTimeout(activeTimeout);
  const delay = detected.updateAvailable ? POST_UPDATE_POLL_MS : pollIntervalMs;
  activeTimeout = setTimeout(async () => {
    const latest = await fetchVersion();
    if (latest && latest.buildId !== __APP_BUILD_ID__) {
      const servedMinBuild =
        typeof latest.minBuild === 'number' ? latest.minBuild : null;
      if (
        !detected.updateAvailable ||
        detected.servedMinBuild !== servedMinBuild
      ) {
        detected = { updateAvailable: true, servedMinBuild };
        listeners.forEach((l) => l(detected));
      }
    }
    if (isBelowMinBuild(OWN_MIN_BUILD, detected.servedMinBuild)) {
      activeTimeout = null;
      return;
    }
    schedulePoll();
  }, delay);
};

const initPolling = (interval: number) => {
  if (pollingInitialized) return;
  if (typeof __APP_BUILD_ID__ === 'undefined' || __APP_BUILD_ID__ === 'dev') {
    return;
  }
  pollingInitialized = true;
  pollIntervalMs = interval;
  schedulePoll();
};

export const useAppVersion = (checkIntervalMs = 60000) => {
  const [state, setState] = useState<VersionState>(() => detected);

  useEffect(() => {
    initPolling(checkIntervalMs);
    listeners.add(setState);
    return () => {
      listeners.delete(setState);
    };
  }, [checkIntervalMs]);

  const reloadApp = () => {
    window.location.reload();
  };

  return {
    updateAvailable: state.updateAvailable,
    mustReload:
      state.updateAvailable &&
      isBelowMinBuild(OWN_MIN_BUILD, state.servedMinBuild),
    servedMinBuild: state.servedMinBuild,
    reloadApp,
  };
};

export const __resetAppVersionForTests = (): void => {
  if (activeTimeout) clearTimeout(activeTimeout);
  activeTimeout = null;
  listeners.clear();
  detected = { updateAvailable: false, servedMinBuild: null };
  pollingInitialized = false;
  pollIntervalMs = 60000;
};

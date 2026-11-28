import { useEffect, useState } from 'react';
import minBuildConfig from '@/config/minBuild.json';
import { isBelowMinBuild } from '@/utils/reloadSafety';

// The reload prompt keys off __APP_BUILD_ID__ (the deployed commit), not
// __APP_VERSION__ (the curated changelog release, which only moves when a
// changelog entry is added and so would miss most deploys).
declare const __APP_BUILD_ID__: string;

/** The minimum build this bundle was built with (config/minBuild.json). */
export const OWN_MIN_BUILD = minBuildConfig.minBuild;

interface VersionInfo {
  version: string;
  buildDate: string;
  buildId?: string;
  minBuild?: number;
}

interface VersionState {
  updateAvailable: boolean;
  /** The served build's minimum build, once a newer build is detected. */
  servedMinBuild: number | null;
}

type Listener = (state: VersionState) => void;

// After an update is found, keep checking slowly so a later must-reload release is still seen.
const POST_UPDATE_POLL_MS = 5 * 60_000;

// Module-level singleton: one polling timer is shared across all hook
// instances so the Sidebar and UpdateNotification don't independently hit
// /version.json every minute. The first caller's interval wins.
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
    // A deployment predating buildId can't be compared; keep polling instead.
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
    // A must-reload is final; nothing a later poll finds would change it.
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

/** Whether a newer build is out and whether it must reload; `checkIntervalMs` is read once, by the first caller. */
export const useAppVersion = (checkIntervalMs = 60000) => {
  // Late subscribers start from the singleton, so no in-effect setState is needed.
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

// Test-only: resets the singleton so each test gets a fresh polling loop.
export const __resetAppVersionForTests = (): void => {
  if (activeTimeout) clearTimeout(activeTimeout);
  activeTimeout = null;
  listeners.clear();
  detected = { updateAvailable: false, servedMinBuild: null };
  pollingInitialized = false;
  pollIntervalMs = 60000;
};

import { useEffect } from 'react';

type AdminSettingsModule = typeof import('@/components/admin/AdminSettings');
let pending: Promise<AdminSettingsModule> | null = null;

export const loadAdminSettings = (): Promise<AdminSettingsModule> => {
  pending ??= import('@/components/admin/AdminSettings').catch(
    (err: unknown) => {
      pending = null;
      throw err;
    }
  );
  return pending;
};

export function preloadAdminSettings(): void {
  loadAdminSettings().catch(() => undefined);
}

export function usePreloadAdminSettings(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preloadAdminSettings, {
        timeout: 10_000,
      });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(preloadAdminSettings, 3000);
    return () => window.clearTimeout(id);
  }, [enabled]);
}

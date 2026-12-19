import { useEffect, type RefObject } from 'react';

export const SETTINGS_TARGET_ATTRIBUTE = 'data-settings-target';

const widgetRoot = (widgetId: string): HTMLElement | null =>
  typeof document === 'undefined'
    ? null
    : document.querySelector<HTMLElement>(
        `[data-widget-id="${widgetId}"]:not([data-widget-portal])`
      );

export const useSettingsTargetMarker = (
  widgetId: string | null,
  open: boolean
): void => {
  useEffect(() => {
    if (!open || !widgetId) return undefined;
    const root = widgetRoot(widgetId);
    root?.setAttribute(SETTINGS_TARGET_ATTRIBUTE, '');
    return () => {
      root?.removeAttribute(SETTINGS_TARGET_ATTRIBUTE);
    };
  }, [open, widgetId]);
};

export interface UseSettingsDrawerFocusArgs {
  widgetId: string | null;
  open: boolean;
  headingRef: RefObject<HTMLElement | null>;
  openerRef?: RefObject<HTMLElement | null>;
}

export const useSettingsDrawerFocus = ({
  widgetId,
  open,
  headingRef,
  openerRef,
}: UseSettingsDrawerFocusArgs): void => {
  useEffect(() => {
    if (!open || !widgetId) return;
    headingRef.current?.focus();
    const opener = openerRef?.current ?? null;

    return () => {
      if (opener && opener.isConnected) {
        opener.focus();
        return;
      }
      const fallback = widgetRoot(widgetId);
      if (!fallback) return;
      if (!fallback.hasAttribute('tabindex')) fallback.tabIndex = -1;
      fallback.focus();
    };
  }, [open, widgetId, headingRef, openerRef]);
};

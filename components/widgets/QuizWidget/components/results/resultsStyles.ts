export const SMALL_TEXT = {
  fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
} as const;

export const SMALL_ICON = {
  width: 'min(12px, 3.8cqmin)',
  height: 'min(12px, 3.8cqmin)',
} as const;

export const BODY_TEXT = {
  fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
} as const;

export const CONTROL_ICON = {
  width: 'min(14px, 4.5cqmin)',
  height: 'min(14px, 4.5cqmin)',
} as const;

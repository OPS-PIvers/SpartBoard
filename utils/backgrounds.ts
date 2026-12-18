import type React from 'react';

export const isExternalBackground = (background: string): boolean =>
  background.startsWith('http') ||
  background.startsWith('data:') ||
  background.startsWith('blob:');

export const isCustomBackground = (background: string): boolean =>
  background.startsWith('custom:');

export const getCustomBackgroundStyle = (
  background: string
): React.CSSProperties => {
  const value = background.slice('custom:'.length);
  if (/^#([0-9a-fA-F]{3}){1,2}$/.test(value) || value.startsWith('rgb')) {
    return { backgroundColor: value };
  }
  if (value.startsWith('linear-gradient(')) {
    return { background: value };
  }
  return {};
};

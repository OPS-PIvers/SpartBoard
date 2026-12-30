export const toQrHex = (
  color: string | undefined,
  fallback: string
): string => {
  const hex = (color ?? '').replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(hex)) return hex.replace(/./g, '$&$&');
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(hex)) return hex.slice(0, 6);
  return fallback;
};

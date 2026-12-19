type GlobalPermissionsErrorHandler = () => void;

let handler: GlobalPermissionsErrorHandler | null = null;
let latched = false;

export const setGlobalPermissionsErrorHandler = (
  next: GlobalPermissionsErrorHandler | null
): void => {
  handler = next;
};

export const reportGlobalPermissionsError = (): boolean => {
  if (latched) return false;
  if (!handler) return false;
  handler();
  latched = true;
  return true;
};

export const __resetGlobalPermissionsErrorsForTests = (): void => {
  handler = null;
  latched = false;
};

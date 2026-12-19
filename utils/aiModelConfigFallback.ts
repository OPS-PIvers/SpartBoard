type AiModelConfigFallbackHandler = () => void;

let handler: AiModelConfigFallbackHandler | null = null;
let latched = false;

export const setAiModelConfigFallbackHandler = (
  next: AiModelConfigFallbackHandler | null
): void => {
  handler = next;
};

export const reportAiModelConfigFallback = (
  usedFallback: boolean | undefined
): boolean => {
  if (!usedFallback) return false;
  if (latched) return false;
  if (!handler) return false;
  handler();
  latched = true;
  return true;
};

export const resetAiModelConfigFallbackLatch = (): void => {
  latched = false;
};

export const __resetAiModelConfigFallbackForTests = (): void => {
  handler = null;
  latched = false;
};

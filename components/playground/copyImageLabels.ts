export type CopyState = 'idle' | 'copying' | 'copied' | 'failed';

export const COPY_LABEL: Record<CopyState, string> = {
  idle: 'Copy image',
  copying: 'Copying',
  copied: 'Copied',
  failed: "Couldn't copy. Try again.",
};

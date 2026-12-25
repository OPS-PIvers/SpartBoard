export const visibleBand = ({
  height,
  fullHeight,
  contentTop,
  contentBottom,
}: {
  height: number;
  fullHeight: number;
  contentTop: number;
  contentBottom: number;
}): { top: number; height: number } => {
  if (height >= fullHeight) return { top: 0, height: fullHeight };
  const contentHeight = contentBottom - contentTop;
  const shown = Math.max(height, contentHeight);
  return {
    top: contentTop - (shown - contentHeight) / 2,
    height: shown,
  };
};

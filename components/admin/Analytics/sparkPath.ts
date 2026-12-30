export function sparkPath(
  values: readonly (number | null)[],
  width: number,
  height: number
): string {
  const max = Math.max(1, ...values.map((v) => v ?? 0));
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  let pen = false;
  return values
    .map((v, i) => {
      if (v === null) {
        pen = false;
        return '';
      }
      const point = `${pen ? 'L' : 'M'}${(i * step).toFixed(1)} ${(height - (v / max) * height).toFixed(1)}`;
      pen = true;
      return point;
    })
    .join('');
}

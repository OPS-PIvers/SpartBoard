export function resolvePeriodNames(obj: {
  periodName?: string;
  periodNames?: string[];
}): string[] {
  if (obj.periodNames && obj.periodNames.length > 0) return obj.periodNames;
  if (obj.periodName) return [obj.periodName];
  return [];
}

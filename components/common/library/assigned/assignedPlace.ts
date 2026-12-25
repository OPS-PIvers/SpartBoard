export interface AssignedPlace {
  id: string;
  at: number;
  from: 'home' | 'all';
}

const places = new Map<string, AssignedPlace>();

export const assignedPlace = (widgetType: string): AssignedPlace | null =>
  places.get(widgetType) ?? null;

export function rememberAssignedPlace(
  widgetType: string,
  place: AssignedPlace | null
): void {
  if (place) places.set(widgetType, place);
  else places.delete(widgetType);
}

export const openAssignedPage = (widgetType: string, id: string): void =>
  rememberAssignedPlace(widgetType, { id, at: Date.now(), from: 'home' });

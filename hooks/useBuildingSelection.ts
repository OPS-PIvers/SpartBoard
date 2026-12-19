import { useState } from 'react';
import type { Building } from '@/config/buildings';

export function useBuildingSelection(
  buildings: readonly Building[]
): [string, (id: string) => void] {
  const first = buildings[0]?.id ?? '';
  const [selectedId, setSelectedId] = useState<string>(first);

  const hasMatch = buildings.some((b) => b.id === selectedId);
  if (!hasMatch && selectedId !== first) {
    setSelectedId(first);
  }

  return [selectedId, setSelectedId];
}

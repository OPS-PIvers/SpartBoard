import { useContext } from 'react';
import { useAuth } from '@/context/useAuth';
import { WidgetBuildingOverrideContext } from '@/context/WidgetBuildingContextValue';
import { canonicalBuildingId } from '@/config/buildings';
import { WidgetData } from '@/types';

export function useWidgetBuildingId(widget: WidgetData): string | undefined {
  const override = useContext(WidgetBuildingOverrideContext);
  const { selectedBuildings = [] } = useAuth();
  if (override) {
    return canonicalBuildingId(widget.buildingId ?? override);
  }
  return resolveWidgetBuildingId(widget, selectedBuildings);
}

export function resolveWidgetBuildingId(
  widget: Pick<WidgetData, 'buildingId'>,
  selectedBuildings: string[]
): string | undefined {
  const canonicalSelected = selectedBuildings.map((id) =>
    canonicalBuildingId(id)
  );
  if (widget.buildingId) {
    const widgetCanonical = canonicalBuildingId(widget.buildingId);
    if (canonicalSelected.includes(widgetCanonical)) {
      return widgetCanonical;
    }
  }
  return canonicalSelected[0];
}

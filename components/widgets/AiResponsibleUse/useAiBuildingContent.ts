import { useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { useWidgetBuildingId } from '@/hooks/useWidgetBuildingId';
import { canonicalizeBuildingKeyedRecord } from '@/config/buildings';
import { resolveAiContent } from '@/utils/aiResponsibleUse';
import type { AiResponsibleUseGlobalConfig, WidgetData } from '@/types';

export function useAiBuildingContent(widget: WidgetData) {
  const { featurePermissions } = useAuth();
  const buildingId = useWidgetBuildingId(widget);

  return useMemo(() => {
    const perm = featurePermissions.find(
      (p) => p.widgetType === 'ai-responsible-use'
    );
    const global = perm?.config as AiResponsibleUseGlobalConfig | undefined;
    const building = buildingId
      ? canonicalizeBuildingKeyedRecord(global?.buildingDefaults ?? {})[
          buildingId
        ]
      : undefined;
    return resolveAiContent(building);
  }, [featurePermissions, buildingId]);
}

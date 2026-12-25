import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import {
  useIsActiveBoardReadOnly,
  useIsWidgetSelected,
} from '@/context/dashboardCanvasStore';
import { useInSubShare } from '@/hooks/useShareContent';
import type { WidgetData } from '@/types';

export const useFaceEditEnabled = (): boolean =>
  useContext(AuthContext)?.canAccessFeature('widget-face-edit') === true;

export const useWidgetFaceEdit = (
  widget: WidgetData
): { canEdit: boolean; editing: boolean } => {
  const enabled = useFaceEditEnabled();
  const readOnly = useIsActiveBoardReadOnly();
  const inSubShare = useInSubShare();
  const selected = useIsWidgetSelected(widget.id);
  const canEdit = enabled && !readOnly && !inSubShare && !widget.isLocked;
  return { canEdit, editing: canEdit && selected };
};

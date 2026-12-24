import React from 'react';
import type { WidgetData } from '@/types';
import { useFaceEditEnabled } from '@/components/widgets/faceEdit/useWidgetFaceEdit';
import { EditableLinks } from './EditableLinks';
import { LinksFace } from './LinksFace';

export const UrlWidget: React.FC<{ widget: WidgetData }> = ({ widget }) =>
  useFaceEditEnabled() ? (
    <EditableLinks widget={widget} />
  ) : (
    <LinksFace widget={widget} />
  );

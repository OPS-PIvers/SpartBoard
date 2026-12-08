import { Button } from '@/components/common/Button';
import React from 'react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import { tourAttr } from '@/config/tourAnchors';

export const ProjectsLibraryField: React.FC<{ ctx: CustomRenderCtx }> = ({
  ctx,
}) => {
  return (
    <Button
      id={ctx.id}
      type="button"
      onClick={() =>
        ctx.updateConfig({ view: 'manager', managerTab: 'library' })
      }
      textCase="sentence"
      fullWidth
      {...tourAttr(
        'widget-settings.projects.library',
        ctx.widget.id,
        ctx.widget.type
      )}
    >
      {ctx.t('widgetSettings.projects.goToLibrary')}
    </Button>
  );
};

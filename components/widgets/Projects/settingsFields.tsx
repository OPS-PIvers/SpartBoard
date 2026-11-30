import React from 'react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import { tourAttr } from '@/config/tourAnchors';

export const ProjectsLibraryField: React.FC<{ ctx: CustomRenderCtx }> = ({
  ctx,
}) => {
  return (
    <button
      id={ctx.id}
      type="button"
      onClick={() =>
        ctx.updateConfig({ view: 'manager', managerTab: 'library' })
      }
      className="w-full rounded-lg bg-brand-blue-primary px-3 py-2 text-sm text-white transition-colors hover:bg-brand-blue-dark focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary focus:ring-offset-2"
      {...tourAttr(
        'widget-settings.projects.library',
        ctx.widget.id,
        ctx.widget.type
      )}
    >
      {ctx.t('widgetSettings.projects.goToLibrary')}
    </button>
  );
};

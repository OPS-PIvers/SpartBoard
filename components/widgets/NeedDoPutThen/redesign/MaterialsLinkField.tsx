import React from 'react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import { useDashboard } from '@/context/useDashboard';
import { tourAttr } from '@/config/tourAnchors';
import { openConnectionEditor } from '@/context/connectionsUiStore';
import { getTitle } from '@/utils/widgetHelpers';
import { useLinkMaterials } from './useMaterialsNeedItems';

/** Where the Need column's items come from, and a one-tap link to a Materials widget. */
export const MaterialsLinkField: React.FC<{ ctx: CustomRenderCtx }> = ({
  ctx,
}) => {
  const { activeDashboard } = useDashboard();
  const { canLink, link } = useLinkMaterials(ctx.widget);
  const leader =
    ctx.followLeader?.type === 'materials' ? ctx.followLeader : null;

  if (!leader) {
    if (!canLink) return null;
    return (
      <button
        type="button"
        id={ctx.id}
        aria-labelledby={ctx.labelId}
        onClick={link}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-brand-blue-primary hover:bg-slate-50"
        {...tourAttr(
          'widget-settings.need-do-put-then.link-materials',
          ctx.widget.id,
          ctx.widget.type
        )}
      >
        {ctx.t('widgetSettings.need-do-put-then.useMaterials')}
      </button>
    );
  }

  const follow = activeDashboard?.connections?.find(
    (c) =>
      c.kind === 'follow' &&
      c.followerId === ctx.widget.id &&
      c.leaderId === leader.id
  );
  const title =
    [leader.customTitle?.trim(), ctx.toolLabel?.(leader.type)].find(Boolean) ??
    getTitle(leader);
  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2"
    >
      <span className="min-w-0 text-sm text-slate-700">
        {ctx.t('widgetSettings.need-do-put-then.materialsFrom', { title })}
      </span>
      <button
        type="button"
        disabled={!follow || !activeDashboard}
        onClick={() =>
          follow &&
          activeDashboard &&
          openConnectionEditor(
            activeDashboard.id,
            follow,
            activeDashboard.connections ?? []
          )
        }
        className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-brand-blue-primary hover:bg-slate-100 disabled:opacity-40"
        {...tourAttr(
          'widget-settings.need-do-put-then.materials-connection',
          ctx.widget.id,
          ctx.widget.type
        )}
      >
        {ctx.t('widgetSettings.need-do-put-then.editConnection')}
      </button>
    </div>
  );
};

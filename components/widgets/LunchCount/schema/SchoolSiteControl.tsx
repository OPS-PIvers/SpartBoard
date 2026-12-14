import React from 'react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import { resolveLabel } from '@/components/settings/renderer/resolveLabel';
import { tourAttr } from '@/config/tourAnchors';
import { toLunchCountSchoolSite } from '@/config/buildings';
import { GRADE_OPTIONS_BY_SITE, SCHOOL_SITE_OPTIONS } from './gradeOptions';
import type { LunchCountSchoolSite } from './gradeOptions';
import { Select } from '@/components/common/Select';

// schema-gap: selectWithDependentReset — a site change also resets an invalid gradeLevel and clears cachedMenu.
const SchoolSiteControlImpl: React.FC<CustomRenderCtx> = ({
  config,
  widget,
  updateConfig,
  t,
  id,
  labelId,
  describedBy,
}) => {
  const rawSite =
    typeof config.schoolSite === 'string' ? config.schoolSite : '';
  const site: LunchCountSchoolSite =
    toLunchCountSchoolSite(rawSite) ?? 'schumann-elementary';
  const gradeLevel =
    typeof config.gradeLevel === 'string' ? config.gradeLevel : '';

  return (
    <Select<LunchCountSchoolSite>
      id={id}
      size="sm"
      anchor={tourAttr(
        'widget-settings.lunch-count.school-site',
        widget.id,
        widget.type
      )}
      value={site}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      onChange={(newSite) => {
        const validGrades = GRADE_OPTIONS_BY_SITE[newSite].map((g) => g.value);
        updateConfig({
          schoolSite: newSite,
          cachedMenu: null,
          // Also clear so useNutrislice's staleness check refetches the new site today, not tomorrow.
          lastSyncDate: null,
          gradeLevel: validGrades.includes(gradeLevel) ? gradeLevel : '',
        });
      }}
      options={SCHOOL_SITE_OPTIONS.map((opt) => ({
        value: opt.value,
        label: resolveLabel(t, widget.type, opt.label),
      }))}
    />
  );
};

export const SchoolSiteControl = React.memo(SchoolSiteControlImpl);
SchoolSiteControl.displayName = 'SchoolSiteControl';

import React, { useId } from 'react';
import { TextAreaField } from '@/components/common/TextField';
import { tourAttr } from '@/config/tourAnchors';
import type { WallConversionLayout } from '@/utils/import/aiConversion';
import { LAYOUT_OPTIONS } from '../editor/layoutOptions';
import { SectionsEditor } from '../editor/SectionsEditor';
import type { ActivityWallImportData } from './activityWallImportAdapter';
import { Select } from '@/components/common/Select';

const REVIEW_LAYOUTS: readonly WallConversionLayout[] = [
  'wall',
  'columns',
  'wordcloud',
];

interface ActivityWallImportReviewProps {
  data: ActivityWallImportData;
  onChange: (next: ActivityWallImportData) => void;
}

/** Review step for an AI-made Activity Wall: the prompt, the layout and, for columns, their labels. */
export const ActivityWallImportReview: React.FC<
  ActivityWallImportReviewProps
> = ({ data, onChange }) => {
  const promptId = useId();
  const layoutId = useId();
  return (
    <div className="space-y-4">
      <div>
        <label
          className="mb-1 block text-sm font-bold text-slate-700"
          htmlFor={promptId}
        >
          Prompt
        </label>
        <TextAreaField
          id={promptId}
          anchor={tourAttr('import-review.wall-prompt')}
          rows={3}
          value={data.prompt}
          onChange={(v) => onChange({ ...data, prompt: v })}
        />
      </div>
      <div>
        <label
          className="mb-1 block text-sm font-bold text-slate-700"
          htmlFor={layoutId}
        >
          Layout
        </label>
        <Select<WallConversionLayout>
          id={layoutId}
          anchor={tourAttr('import-review.wall-layout')}
          value={data.layout}
          onChange={(layout) => onChange({ ...data, layout })}
          options={LAYOUT_OPTIONS.filter((o) =>
            REVIEW_LAYOUTS.includes(o.layout as WallConversionLayout)
          ).map((o) => ({
            value: o.layout as WallConversionLayout,
            label: o.label,
          }))}
        />
      </div>
      {data.layout === 'columns' && (
        <SectionsEditor
          layout="columns"
          value={{ sections: data.sections }}
          onChange={(patch) =>
            onChange({ ...data, sections: patch.sections ?? [] })
          }
        />
      )}
    </div>
  );
};

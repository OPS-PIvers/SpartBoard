import React, { useState } from 'react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { RATING_CHOICES } from '@/config/professionalLearningModules';
import { type FeedbackStatement } from '@/functions/src/shared/learningFeedback';

interface Props {
  anchorKey: string;
  statements: FeedbackStatement[];
  busy: boolean;
  onSubmit: (ratings: Record<string, number>) => void;
}

const OPTIONS = RATING_CHOICES.map((n) => ({
  value: String(n),
  label: String(n),
}));

export const FeedbackPart: React.FC<Props> = ({
  anchorKey,
  statements,
  busy,
  onSubmit,
}) => {
  const [ratings, setRatings] = useState<Record<string, number>>({});
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <p className="text-sm text-slate-600">Reports show averages only.</p>
      <ol className="flex flex-col gap-4">
        {statements.map((s, i) => (
          <li
            key={s.id}
            className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4"
          >
            <p className="text-sm font-semibold break-words text-slate-900">
              {s.text}
            </p>
            <SegmentedControl
              role="radiogroup"
              size="touch"
              fullWidth
              ariaLabel={s.text}
              value={s.id in ratings ? String(ratings[s.id]) : ''}
              onChange={(v) =>
                setRatings((prev) => ({ ...prev, [s.id]: Number(v) }))
              }
              options={OPTIONS}
              anchor={tourFieldAttr(
                'learning.part-rating',
                'learning',
                `${anchorKey}-${i + 1}`
              )}
            />
            <div className="flex justify-between text-xs text-slate-600">
              <span>Strongly disagree</span>
              <span>Strongly agree</span>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex justify-center">
        <Button
          textCase="sentence"
          isLoading={busy}
          disabled={busy || !statements.every((s) => s.id in ratings)}
          onClick={() => onSubmit(ratings)}
          {...tourFieldAttr('learning.part-submit', 'learning', anchorKey)}
        >
          Submit
        </Button>
      </div>
    </div>
  );
};

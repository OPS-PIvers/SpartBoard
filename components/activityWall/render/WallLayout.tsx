import React from 'react';
import { SubmissionCard } from './SubmissionCard';
import { AddSpot } from './AddSpot';
import { showsCornerAddSpot } from './addSpots';
import { prepareSubmissions, wallScale } from './scale';
import type { WallRenderProps } from './types';

export const WallLayout: React.FC<WallRenderProps> = ({
  submissions,
  mode,
  showNames,
  onAddAt,
  ...actions
}) => {
  const scale = wallScale(mode);
  const cornerSpot = showsCornerAddSpot(mode, onAddAt);
  const items = prepareSubmissions(submissions, mode);

  const trackMin = mode === 'widget' ? 'min(180px, 45cqw)' : '180px';

  return (
    <div className="group relative h-full w-full">
      <div
        className="grid h-full w-full content-start items-start overflow-auto"
        style={{
          gap: scale.gap,
          padding: scale.pad,
          paddingBottom: mode === 'student' && onAddAt ? '5.5rem' : scale.pad,
          gridAutoRows: 'min-content',
          gridTemplateColumns: `repeat(auto-fill, minmax(${trackMin}, 1fr))`,
        }}
        data-testid="aw-layout-wall"
      >
        {items.map((submission) => (
          <SubmissionCard
            key={submission.id}
            submission={submission}
            mode={mode}
            showNames={showNames}
            {...actions}
          />
        ))}
      </div>
      {cornerSpot && (
        <AddSpot
          mode={mode}
          placement={{}}
          onAddAt={onAddAt}
          className="absolute shadow-lg"
          style={{ right: scale.pad, bottom: scale.pad }}
        />
      )}
    </div>
  );
};

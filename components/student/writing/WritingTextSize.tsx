import React from 'react';
import { AArrowDown, AArrowUp } from 'lucide-react';
import { IconButton } from '@/components/common/IconButton';
import type { WritingTextSizeControl } from './useWritingTextSize';

export const WritingTextSizeButtons: React.FC<WritingTextSizeControl> = ({
  canShrink,
  canGrow,
  shrink,
  grow,
}) => (
  <div className="flex items-center gap-1">
    {/* no-tour-anchor: student page; live tours run in the teacher app */}
    <IconButton
      icon={<AArrowDown className="h-5 w-5" aria-hidden="true" />}
      label="Smaller text"
      variant="muted"
      size="lg"
      shape="square"
      onClick={shrink}
      disabled={!canShrink}
    />
    {/* no-tour-anchor: student page; live tours run in the teacher app */}
    <IconButton
      icon={<AArrowUp className="h-5 w-5" aria-hidden="true" />}
      label="Larger text"
      variant="muted"
      size="lg"
      shape="square"
      onClick={grow}
      disabled={!canGrow}
    />
  </div>
);

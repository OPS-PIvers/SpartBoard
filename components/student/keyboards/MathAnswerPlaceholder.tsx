import React from 'react';

export const MathAnswerPlaceholder: React.FC<{ className: string }> = ({
  className,
}) => (
  <div
    aria-hidden
    data-testid="math-answer-placeholder"
    className={`min-h-[3.5rem] px-4 py-2 border-2 rounded-2xl ${className}`}
  />
);

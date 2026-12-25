import React from 'react';

export const WordLimitLine: React.FC<{
  message: string | null | undefined;
}> = ({ message }) => (
  <p
    id="word-limit-status"
    role="status"
    className="min-h-5 text-sm font-semibold text-brand-red-primary"
  >
    {message}
  </p>
);

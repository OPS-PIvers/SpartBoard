import React from 'react';

export const SubmitStatusLine: React.FC<{
  error: string | null | undefined;
  limit?: string | null;
  id?: string;
}> = ({ error, limit, id }) => (
  <p
    key={error ? 'error' : 'limit'}
    id={id}
    role={error ? 'alert' : 'status'}
    className="min-h-5 text-sm font-semibold text-brand-red-primary"
  >
    {error ?? limit}
  </p>
);

import React from 'react';

export const CardKeyTarget: React.FC<{
  label: string;
  revealed: boolean;
  describedBy?: string;
}> = ({ label, revealed, describedBy }) => (
  // no-tour-anchor: button for a generated card
  <button
    type="button"
    aria-label={label}
    aria-pressed={revealed}
    aria-describedby={describedBy}
    onKeyDown={(e) => {
      if (e.repeat) e.preventDefault();
    }}
    className="absolute inset-0 z-20 cursor-pointer rounded-xl focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-brand-blue-primary"
  />
);

import React from 'react';
import { SquareArrowDownLeft, SquareArrowOutUpRight } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';

/** Moves a dialog into its own browser window, or back onto the page. */
export const PopOutToggleButton: React.FC<{
  poppedOut: boolean;
  onToggle: () => void;
}> = ({ poppedOut, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-pressed={poppedOut}
    aria-label={poppedOut ? 'Move back to main window' : 'Open in new window'}
    title={poppedOut ? 'Move back to main window' : 'Open in new window'}
    {...tourAttr('modal.pop-out')}
    className="p-1.5 rounded-full transition-colors text-white/80 hover:bg-white/15 hover:text-white shrink-0 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-white"
  >
    {poppedOut ? (
      <SquareArrowDownLeft size={18} aria-hidden />
    ) : (
      <SquareArrowOutUpRight size={18} aria-hidden />
    )}
  </button>
);

import React from 'react';
import { ArrowLeftToLine, ArrowRightToLine } from 'lucide-react';
import { tourTypeAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

const BTN_CLASS =
  'flex items-center justify-center rounded-lg text-slate-700 hover:bg-white disabled:opacity-30 disabled:grayscale disabled:hover:bg-transparent transition-all';
const BTN_STYLE: React.CSSProperties = { padding: 'min(8px, 2cqmin)' };

export const ReorderPageControl: React.FC<{
  onMovePage: (dir: -1 | 1) => void;
  pageOpBusy: boolean;
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  iconStyle: React.CSSProperties;
}> = ({ onMovePage, pageOpBusy, canMoveEarlier, canMoveLater, iconStyle }) => {
  const allDisabled = !canMoveEarlier && !canMoveLater;
  return (
    <div
      role="group"
      aria-label="Reorder page"
      className={`flex items-center rounded-xl bg-slate-100 border border-slate-200 shadow-xs transition-opacity ${
        allDisabled ? 'opacity-50' : 'opacity-100'
      }`}
      style={{ padding: 'min(2px, 0.5cqmin)', gap: 'min(2px, 0.5cqmin)' }}
    >
      <button
        type="button"
        onClick={() => onMovePage(-1)}
        {...tourTypeAttr('smart-notebook.move-page-earlier', 'smartNotebook')}
        disabled={pageOpBusy || !canMoveEarlier}
        className={BTN_CLASS}
        style={BTN_STYLE}
        title="Move this page earlier in the notebook"
        aria-label="Move page earlier"
      >
        <ArrowLeftToLine style={iconStyle} />
      </button>
      <SectionLabel
        as="span"
        size="inherit"
        weight="black"
        block={false}
        className="select-none"
        aria-hidden
        style={{
          fontSize: 'calc(min(9px, 2.2cqmin) * var(--widget-text-scale, 1))',
          padding: '0 min(4px, 1cqmin)',
        }}
      >
        Move
      </SectionLabel>
      <button
        type="button"
        onClick={() => onMovePage(1)}
        {...tourTypeAttr('smart-notebook.move-page-later', 'smartNotebook')}
        disabled={pageOpBusy || !canMoveLater}
        className={BTN_CLASS}
        style={BTN_STYLE}
        title="Move this page later in the notebook"
        aria-label="Move page later"
      >
        <ArrowRightToLine style={iconStyle} />
      </button>
    </div>
  );
};

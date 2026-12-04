import React from 'react';
import { ChevronDown, Target } from 'lucide-react';
import { ChipSelect } from '@/components/common/ChipSelect';
import { useDashboard } from '@/context/useDashboard';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

interface SelectClassButtonProps {
  onSelect: (rosterId: string) => void;
  anchor?: TourAnchorAttrs;
  /** Toolbar-sized white chip instead of the empty-state primary button. */
  compact?: boolean;
  className?: string;
}

/** "Select class" button for a roster widget with no class; renders nothing when the teacher has no classes. */
export const SelectClassButton: React.FC<SelectClassButtonProps> = ({
  onSelect,
  anchor,
  compact = false,
  className = '',
}) => {
  const { rosters } = useDashboard();
  if (rosters.length === 0) return null;

  const iconStyle = compact
    ? {
        width: 'clamp(14px, 4cqmin, 22px)',
        height: 'clamp(14px, 4cqmin, 22px)',
      }
    : {
        width: 'max(12px, min(14px, 3.5cqmin))',
        height: 'max(12px, min(14px, 3.5cqmin))',
      };
  const shell = compact
    ? 'flex items-center rounded-xl bg-white border border-slate-200 text-brand-blue-primary font-black uppercase tracking-widest hover:bg-slate-50 transition-colors'
    : 'flex items-center bg-brand-blue-primary text-white rounded-full font-bold hover:bg-brand-blue-dark transition-colors';
  const style: React.CSSProperties = compact
    ? {
        gap: 'clamp(6px, 1.5cqmin, 10px)',
        padding: 'clamp(6px, 1.5cqmin, 10px) clamp(10px, 2.5cqmin, 18px)',
        minHeight: 'clamp(32px, 8cqmin, 48px)',
        fontSize:
          'calc(clamp(13px, 3.5cqmin, 18px) * var(--widget-text-scale, 1))',
      }
    : {
        gap: 'min(8px, 2cqmin)',
        padding: 'max(6px, min(8px, 2cqmin)) max(12px, min(16px, 4cqmin))',
        minHeight: '44px',
        fontSize:
          'calc(max(11px, min(14px, 3.5cqmin)) * var(--widget-text-scale, 1))',
      };

  return (
    <ChipSelect
      face={
        <>
          <Target aria-hidden className="shrink-0" style={iconStyle} />
          <span className="truncate min-w-0">Select class</span>
          <ChevronDown
            aria-hidden
            className="shrink-0 opacity-70"
            style={iconStyle}
          />
        </>
      }
      value=""
      anchor={anchor}
      ariaLabel="Select class"
      onChange={(rosterId) => {
        if (!rosterId) return;
        onSelect(rosterId);
      }}
      className={`${shell} ${className}`.trim()}
      style={style}
    >
      <option value="" disabled>
        Select class
      </option>
      {rosters.map((r) => (
        <option key={r.id} value={r.id}>
          {`${r.name} (${r.studentCount})`}
        </option>
      ))}
    </ChipSelect>
  );
};

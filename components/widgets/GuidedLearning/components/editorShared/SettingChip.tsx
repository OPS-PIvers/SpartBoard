import { useRef, useState } from 'react';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { createPortal } from 'react-dom';
import { WidgetAccentScope } from '@/components/common/WidgetAccentScope';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useClickOutside } from '@/hooks/useClickOutside';
import { Z_INDEX } from '@/config/zIndex';
import { usePopoverPosition } from './usePopoverPosition';

interface SettingChipOption<T extends string> {
  value: T;
  label: string;
  desc?: string;
}

interface SettingChipProps<T extends string> {
  label: string;
  icon: LucideIcon;
  value: T;
  options: SettingChipOption<T>[];
  onChange: (next: T) => void;
  anchor?: TourAnchorAttrs;
  optionAnchor?: (value: T) => TourAnchorAttrs;
}

const SETTING_CHIP_POPOVER_WIDTH = 220;

export function SettingChip<T extends string>({
  label,
  icon: Icon,
  value,
  options,
  onChange,
  anchor,
  optionAnchor,
}: SettingChipProps<T>) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  useClickOutside(containerRef, () => setOpen(false), [popoverRef]);

  const current = options.find((o) => o.value === value);
  const currentLabel = current?.label ?? value;
  const pos = usePopoverPosition(open, triggerRef, SETTING_CHIP_POPOVER_WIDTH);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        {...anchor}
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={`${label}: ${currentLabel}`}
        aria-label={`${label}: ${currentLabel}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-bold whitespace-nowrap transition-colors ${
          open
            ? 'border-brand-blue-primary bg-brand-blue-primary/10 text-brand-blue-primary'
            : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
        }`}
      >
        <Icon className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
        <span>{currentLabel}</span>
        <ChevronDown className="w-3 h-3 text-slate-400" />
      </button>
      {open &&
        pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <WidgetAccentScope>
            <MenuPanel
              ref={popoverRef}
              data-widget-portal=""
              data-click-outside-ignore="true"
              className="overflow-hidden"
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                width: SETTING_CHIP_POPOVER_WIDTH,
                zIndex: Z_INDEX.modalContent,
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.nativeEvent.stopImmediatePropagation();
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
            >
              {options.map((opt) => {
                const isCurrent = opt.value === value;
                return (
                  <MenuRow
                    {...optionAnchor?.(opt.value)}
                    key={opt.value}
                    label={opt.label}
                    description={opt.desc}
                    checked={isCurrent}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  />
                );
              })}
            </MenuPanel>
          </WidgetAccentScope>,
          document.body
        )}
    </div>
  );
}

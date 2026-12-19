import React, { useRef, useState } from 'react';
import { TextAreaField } from '@/components/common/TextField';
import { createPortal } from 'react-dom';
import { WidgetAccentScope } from '@/components/common/WidgetAccentScope';
import { ChevronDown, MessageSquare } from 'lucide-react';
import { useClickOutside } from '@/hooks/useClickOutside';
import { Z_INDEX } from '@/config/zIndex';
import { usePopoverPosition } from './usePopoverPosition';
import { tourAttr } from '@/config/tourAnchors';
import { Checkbox } from '@/components/common/Checkbox';

interface WelcomeChipProps {
  enabled: boolean;
  message: string;
  onEnabledChange: (next: boolean) => void;
  onMessageChange: (next: string) => void;
}

const WELCOME_CHIP_POPOVER_WIDTH = 320;

export const WelcomeChip: React.FC<WelcomeChipProps> = ({
  enabled,
  message,
  onEnabledChange,
  onMessageChange,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  useClickOutside(containerRef, () => setOpen(false), [popoverRef]);

  const trimmed = message.trim();
  const status = enabled && trimmed.length > 0 ? 'On' : 'Off';
  const pos = usePopoverPosition(open, triggerRef, WELCOME_CHIP_POPOVER_WIDTH);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        {...tourAttr('gl-editor.welcome')}
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Welcome screen — customize what students see before they start"
        aria-label={`Welcome screen: ${status}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-bold whitespace-nowrap transition-colors ${
          open || status === 'On'
            ? 'border-brand-blue-primary bg-brand-blue-primary/10 text-brand-blue-primary'
            : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
        }`}
      >
        <MessageSquare
          className="w-3.5 h-3.5 text-slate-500"
          aria-hidden="true"
        />
        <span>{status}</span>
        <ChevronDown className="w-3 h-3 text-slate-400" />
      </button>
      {open &&
        pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <WidgetAccentScope>
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Welcome screen settings"
              data-click-outside-ignore="true"
              data-widget-portal=""
              className="rounded-xl border border-slate-200 bg-white p-3 shadow-lg"
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                width: WELCOME_CHIP_POPOVER_WIDTH,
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
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <Checkbox
                  anchor={tourAttr('gl-editor.welcome-enabled')}
                  checked={enabled}
                  onChange={(checked) => onEnabledChange(checked)}
                  className="mt-0.5"
                />
                <span className="font-bold text-xs">Show welcome screen</span>
              </label>
              <TextAreaField
                anchor={tourAttr('gl-editor.welcome-message')}
                value={message}
                onChange={onMessageChange}
                disabled={!enabled}
                rows={3}
                placeholder="What should students know before they begin?"
                resize="none"
                className="mt-2"
              />
            </div>
          </WidgetAccentScope>,
          document.body
        )}
    </div>
  );
};

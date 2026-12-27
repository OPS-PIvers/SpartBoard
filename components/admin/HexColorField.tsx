import React, { useState } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

import { TextLinkButton } from '@/components/common/TextLinkButton';
const isValidHex = (color?: string): boolean =>
  typeof color === 'string' &&
  /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color);

const BARE_HEX_RE = /^([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const toStandardHex = (color: string | undefined, fallback: string): string => {
  const hex = (color && isValidHex(color) ? color : fallback).replace('#', '');
  if (hex.length === 3) {
    return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`.toLowerCase();
  }
  if (hex.length === 8) {
    return `#${hex.slice(0, 6)}`.toLowerCase();
  }
  return `#${hex}`.toLowerCase();
};

interface HexColorFieldProps {
  value: string | undefined;
  onChange: (next: string | undefined) => void;
  fallback: string;
  ariaLabel: string;
  id?: string;
  swatchClassName?: string;
  inputClassName?: string;
  anchors?: {
    swatch?: TourAnchorAttrs;
    input?: TourAnchorAttrs;
    clear?: TourAnchorAttrs;
  };
}

export const HexColorField: React.FC<HexColorFieldProps> = ({
  value,
  onChange,
  fallback,
  ariaLabel,
  id,
  swatchClassName = 'w-10 h-8 rounded-sm border border-slate-300 cursor-pointer p-0.5 bg-white shrink-0',
  inputClassName = 'flex-1 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-sm focus:ring-1 focus:ring-blue-500 outline-hidden',
  anchors,
}) => {
  const [draft, setDraft] = useState(value ?? '');
  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    setDraft(value ?? '');
  }

  return (
    <div className="flex items-center gap-3">
      <input
        type="color"
        value={toStandardHex(value, fallback)}
        onChange={(e) => onChange(e.target.value)}
        className={swatchClassName}
        aria-label={ariaLabel}
        {...anchors?.swatch}
      />
      <input
        id={id}
        type="text"
        aria-label={id ? undefined : ariaLabel}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          let next = draft.trim();
          if (next !== '' && !next.startsWith('#') && BARE_HEX_RE.test(next)) {
            next = `#${next}`;
          }
          if (next === '') {
            if (value !== undefined) onChange(undefined);
          } else if (isValidHex(next)) {
            if (next !== value) onChange(next);
            setDraft(next);
          } else {
            setDraft(value ?? '');
          }
        }}
        placeholder={fallback}
        className={inputClassName}
        {...anchors?.input}
      />
      {value && (
        <TextLinkButton
          onClick={() => onChange(undefined)}
          anchor={anchors?.clear}
          tone="danger-hover"
        >
          Clear
        </TextLinkButton>
      )}
    </div>
  );
};

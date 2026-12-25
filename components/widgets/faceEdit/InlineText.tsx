import React, { useRef, useState } from 'react';
import { TextField } from '@/components/common/TextField';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { isImeComposing } from '@/utils/imeComposing';

type Styler =
  | React.CSSProperties
  | ((text: string, editing: boolean) => React.CSSProperties);

export const InlineText: React.FC<{
  value: string;
  onSave?: (value: string) => void;
  fieldLabel: string;
  editLabel: string;
  anchor: TourAnchorAttrs;
  widgetId?: string;
  className: string;
  buttonClassName: string;
  style: Styler;
  inputStyle: React.CSSProperties;
  tooltip?: boolean;
  children?: React.ReactNode;
}> = ({
  value,
  onSave,
  fieldLabel,
  editLabel,
  anchor,
  widgetId,
  className,
  buttonClassName,
  style,
  inputStyle,
  tooltip = false,
  children = value,
}) => {
  const [edit, setEdit] = useState<{
    text: string;
    save: (value: string) => void;
  } | null>(null);
  const settledRef = useRef(false);
  const styleFor = (text: string, editing = false) =>
    typeof style === 'function' ? style(text, editing) : style;

  if (edit) {
    const commit = () => {
      if (settledRef.current) return;
      settledRef.current = true;
      const next = edit.text.trim();
      setEdit(null);
      if (next && next !== value) edit.save(next);
    };
    return (
      <TextField
        autoFocus
        variant="inline"
        size="xs"
        value={edit.text}
        aria-label={fieldLabel}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(text) => setEdit({ ...edit, text })}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !isImeComposing(e)) {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            settledRef.current = true;
            setEdit(null);
          }
        }}
        anchor={anchor}
        data-tour-widget={widgetId}
        className={`${className} block min-w-0`}
        style={{
          ...styleFor(edit.text, true),
          borderWidth: 2,
          boxShadow: 'none',
          borderRadius: '0.5rem',
          ...inputStyle,
        }}
      />
    );
  }

  if (!onSave) {
    return (
      <div
        title={tooltip ? value : undefined}
        className={className}
        style={styleFor(value)}
      >
        {children}
      </div>
    );
  }

  return (
    <button
      type="button"
      title={tooltip ? value : editLabel}
      aria-label={`${editLabel}: ${value}`}
      onClick={() => {
        settledRef.current = false;
        setEdit({ text: value, save: onSave });
      }}
      {...anchor}
      data-tour-widget={widgetId}
      className={`${className} rounded-lg cursor-text [-webkit-tap-highlight-color:transparent] ${buttonClassName}`}
      style={styleFor(value)}
    >
      {children}
    </button>
  );
};

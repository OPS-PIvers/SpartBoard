import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tourFieldAttr } from '@/config/tourAnchors';
import { TextField } from '@/components/common/TextField';
import { isImeComposing } from '@/utils/imeComposing';

/** A team name on the widget face; with onRename, a click turns it into a text box. */
export const TeamNameFace: React.FC<{
  name: string;
  onRename?: (name: string) => void;
  className: string;
  /** A function sizes the text to fit what is shown, including the name being typed. */
  style:
    | React.CSSProperties
    | ((text: string, editing: boolean) => React.CSSProperties);
  fieldKey: string;
  widgetId?: string;
  children: React.ReactNode;
}> = ({ name, onRename, className, style, fieldKey, widgetId, children }) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  // Set once Enter, Escape or blur ends an edit, so the blur fired as the box unmounts does nothing.
  const settledRef = useRef(false);
  const styleFor = (text: string, editing = false) =>
    typeof style === 'function' ? style(text, editing) : style;

  if (!onRename) {
    return (
      <div title={name} className={className} style={styleFor(name)}>
        {children}
      </div>
    );
  }

  if (draft !== null) {
    const commit = () => {
      if (settledRef.current) return;
      settledRef.current = true;
      const next = draft.trim();
      setDraft(null);
      if (next && next !== name) onRename(next);
    };
    return (
      <TextField
        autoFocus
        variant="inline"
        size="xs"
        value={draft}
        aria-label={t('widgets.scoreboard.teamName')}
        onFocus={(e) => e.currentTarget.select()}
        onChange={setDraft}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !isImeComposing(e)) {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            settledRef.current = true;
            setDraft(null);
          }
        }}
        anchor={tourFieldAttr('scoreboard.team-name', 'scoreboard', fieldKey)}
        data-tour-widget={widgetId}
        className={`${className} block min-w-0`}
        // White on the team color, sized like the name it replaces.
        style={{
          ...styleFor(draft, true),
          color: '#fff',
          backgroundColor: 'rgb(255 255 255 / 0.15)',
          borderColor: '#fff',
          borderWidth: 2,
          boxShadow: 'none',
          borderRadius: '0.5rem',
        }}
      />
    );
  }

  return (
    <button
      type="button"
      title={name}
      aria-label={`${t('widgets.scoreboard.renameTeam')}: ${name}`}
      onClick={() => {
        settledRef.current = false;
        setDraft(name);
      }}
      {...tourFieldAttr('scoreboard.team-name', 'scoreboard', fieldKey)}
      data-tour-widget={widgetId}
      className={`${className} rounded-lg cursor-text hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white [-webkit-tap-highlight-color:transparent]`}
      style={styleFor(name)}
    >
      {children}
    </button>
  );
};

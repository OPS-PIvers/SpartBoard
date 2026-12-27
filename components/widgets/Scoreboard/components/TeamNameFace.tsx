import React from 'react';
import { useTranslation } from 'react-i18next';
import { InlineText } from '@/components/widgets/faceEdit/InlineText';
import { tourFieldAttr } from '@/config/tourAnchors';

export const TeamNameFace: React.FC<{
  name: string;
  onRename?: (name: string) => void;
  className: string;
  style:
    | React.CSSProperties
    | ((text: string, editing: boolean) => React.CSSProperties);
  fieldKey: string;
  widgetId?: string;
  children: React.ReactNode;
}> = ({ name, onRename, className, style, fieldKey, widgetId, children }) => {
  const { t } = useTranslation();
  return (
    <InlineText
      tooltip
      value={name}
      onSave={onRename}
      fieldLabel={t('widgets.scoreboard.teamName')}
      editLabel={t('widgets.scoreboard.renameTeam')}
      anchor={tourFieldAttr('scoreboard.team-name', 'scoreboard', fieldKey)}
      widgetId={widgetId}
      className={className}
      buttonClassName="hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
      style={style}
      inputStyle={{
        color: '#fff',
        backgroundColor: 'rgb(255 255 255 / 0.15)',
        borderColor: '#fff',
      }}
    >
      {children}
    </InlineText>
  );
};

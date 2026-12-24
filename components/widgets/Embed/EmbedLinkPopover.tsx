import React from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/components/common/TextField';
import { ItemEditPopover } from '@/components/widgets/faceEdit/ItemEditPopover';
import { isValidUrl } from '@/components/widgets/UrlWidget/url';
import { tourAttr } from '@/config/tourAnchors';
import type { WidgetData } from '@/types';

export const EmbedLinkPopover: React.FC<{
  widget: WidgetData;
  anchorRef: React.RefObject<HTMLElement | null>;
  savedUrl: string;
  onSave: (url: string) => void;
  onClose: () => void;
}> = ({ widget, anchorRef, savedUrl, onSave, onClose }) => {
  const { t } = useTranslation();
  return (
    <ItemEditPopover<{ url: string }>
      label={t('widgets.url.editLink')}
      anchorRef={anchorRef}
      initial={{ url: savedUrl }}
      isValid={(draft) => draft.url === savedUrl || isValidUrl(draft.url)}
      onSave={(draft) => onSave(draft.url)}
      onClose={onClose}
      doneAnchor={tourAttr('embed.edit-done', widget.id, widget.type)}
    >
      {({ draft, set, showErrors, firstFieldRef }) => (
        <TextField
          label={t('widgetSettings.url.url')}
          type="text"
          inputMode="url"
          autoComplete="off"
          inputRef={firstFieldRef}
          value={draft.url}
          onChange={(url) => set({ url })}
          error={
            showErrors && draft.url !== savedUrl && !isValidUrl(draft.url)
              ? t('widgets.url.invalidUrl')
              : undefined
          }
          anchor={tourAttr('embed.edit-url', widget.id, widget.type)}
        />
      )}
    </ItemEditPopover>
  );
};

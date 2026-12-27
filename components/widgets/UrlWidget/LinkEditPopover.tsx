import React from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/components/common/TextField';
import { ItemEditPopover } from '@/components/widgets/faceEdit/ItemEditPopover';
import { tourAttr } from '@/config/tourAnchors';
import type { WidgetData } from '@/types';
import type { UrlLink } from './LinkTile';
import { normalizeUrl, toSafeLinkHref } from './url';

export interface LinkDraft {
  title: string;
  url: string;
}

export const LinkEditPopover: React.FC<{
  widget: WidgetData;
  link: UrlLink | null;
  anchorRef: React.RefObject<HTMLElement | null>;
  onSave: (draft: LinkDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}> = ({ widget, link, anchorRef, onSave, onDelete, onClose }) => {
  const { t } = useTranslation();
  const initial = { title: link?.title ?? '', url: link?.url ?? '' };
  const isValid = ({ url }: LinkDraft) =>
    (link !== null && url === link.url) || toSafeLinkHref(url) !== null;

  return (
    <ItemEditPopover<LinkDraft>
      label={link ? t('widgets.url.editLink') : t('widgetSettings.url.addLink')}
      anchorRef={anchorRef}
      initial={initial}
      isValid={isValid}
      onSave={(draft) => {
        const urlOk = isValid(draft);
        if (!link && !urlOk) return;
        onSave({
          title: draft.title.trim(),
          url:
            link && (!urlOk || draft.url === link.url)
              ? link.url
              : normalizeUrl(draft.url),
        });
      }}
      onClose={onClose}
      onDelete={onDelete}
      doneAnchor={tourAttr('url.edit-done', widget.id, widget.type)}
      deleteAnchor={tourAttr('url.edit-delete', widget.id, widget.type)}
    >
      {({ draft, set, showErrors, firstFieldRef }) => (
        <>
          <TextField
            label={t('widgetSettings.url.url')}
            type="text"
            inputMode="url"
            autoComplete="off"
            inputRef={firstFieldRef}
            value={draft.url}
            onChange={(url) => set({ url })}
            placeholder={t('widgetSettings.url.urlPlaceholder')}
            error={
              showErrors && !isValid(draft)
                ? t('widgets.url.invalidUrl')
                : undefined
            }
            anchor={tourAttr('url.edit-url', widget.id, widget.type)}
          />
          <TextField
            label={t('widgetSettings.url.title')}
            autoComplete="off"
            value={draft.title}
            onChange={(title) => set({ title })}
            placeholder={t('widgetSettings.url.titlePlaceholder')}
            anchor={tourAttr('url.edit-title', widget.id, widget.type)}
          />
        </>
      )}
    </ItemEditPopover>
  );
};

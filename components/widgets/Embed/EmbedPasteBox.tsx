import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import { isValidUrl } from '@/components/widgets/UrlWidget/url';
import { tourAttr } from '@/config/tourAnchors';
import type { WidgetData } from '@/types';

export const EmbedPasteBox: React.FC<{
  widget: WidgetData;
  onSave: (url: string) => void;
}> = ({ widget, onSave }) => {
  const { t } = useTranslation();
  const [url, setUrl] = useState('');
  const [showError, setShowError] = useState(false);
  return (
    <form
      data-no-drag="true"
      className="flex w-full max-w-sm items-start gap-2 text-left"
      onSubmit={(e) => {
        e.preventDefault();
        if (isValidUrl(url)) onSave(url);
        else setShowError(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget) && isValidUrl(url))
          onSave(url);
      }}
    >
      <TextField
        type="text"
        inputMode="url"
        autoComplete="off"
        size="sm"
        className="min-w-0 flex-1"
        value={url}
        onChange={(value) => {
          setUrl(value);
          setShowError(false);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          setUrl('');
          setShowError(false);
        }}
        aria-label={t('widgets.embed.pasteLink')}
        placeholder={t('widgets.embed.pasteLink')}
        error={showError ? t('widgets.url.invalidUrl') : undefined}
        anchor={tourAttr('embed.paste-link', widget.id, widget.type)}
      />
      <Button
        type="submit"
        size="sm"
        textCase="sentence"
        className="shrink-0"
        {...tourAttr('embed.add-link', widget.id, widget.type)}
      >
        {t('widgetSettings.url.addLink')}
      </Button>
    </form>
  );
};

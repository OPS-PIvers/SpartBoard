import { useTranslation } from 'react-i18next';
import { Pencil } from 'lucide-react';
import { useOpenItem } from '@/components/widgets/faceEdit/useOpenItem';
import { useWidgetFaceEdit } from '@/components/widgets/faceEdit/useWidgetFaceEdit';
import { isValidUrl, normalizeUrl } from '@/components/widgets/UrlWidget/url';
import { tourAttr } from '@/config/tourAnchors';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import type { EmbedConfig, WidgetData } from '@/types';
import { EmbedLinkPopover } from './EmbedLinkPopover';
import { EmbedPasteBox } from './EmbedPasteBox';

export const useEmbedFaceEdit = (widget: WidgetData, showsUrl: boolean) => {
  const { t } = useTranslation();
  const { updateWidget } = useDashboardActions();
  const { canEdit } = useWidgetFaceEdit(widget);
  const { openId, anchorRef, open, close } = useOpenItem();
  const savedUrl = (widget.config as EmbedConfig).url ?? '';
  const isOpen = canEdit && showsUrl && openId !== null;
  const label = t('widgets.url.editLink');

  const save = (value: string) => {
    if (!isValidUrl(value) || value === savedUrl) return;
    updateWidget(widget.id, {
      config: {
        mode: 'url',
        url: normalizeUrl(value),
        isEmbeddable: true,
        blockedReason: '',
      },
    });
  };

  return {
    isOpen,
    pasteBox:
      canEdit && showsUrl ? (
        <EmbedPasteBox widget={widget} onSave={save} />
      ) : undefined,
    editButton:
      canEdit && showsUrl ? (
        <button
          type="button"
          {...tourAttr('embed.edit-link', widget.id, widget.type)}
          onClick={(e) => open(widget.id, e.currentTarget)}
          className="bg-white/80 backdrop-blur-xs hover:bg-white text-slate-500 hover:text-blue-500 shadow-xs border border-slate-200/50 rounded-lg transition-colors flex items-center justify-center"
          style={{ padding: 'min(8px, 1vmin)' }}
          title={label}
          aria-label={label}
        >
          <Pencil
            aria-hidden="true"
            style={{ width: 'min(16px, 2vmin)', height: 'min(16px, 2vmin)' }}
          />
        </button>
      ) : null,
    popover: isOpen ? (
      <EmbedLinkPopover
        widget={widget}
        anchorRef={anchorRef}
        savedUrl={savedUrl}
        onSave={save}
        onClose={close}
      />
    ) : null,
  };
};

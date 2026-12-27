import React from 'react';
import { useTranslation } from 'react-i18next';
import { EditPencil } from '@/components/widgets/faceEdit/EditPencil';
import { FaceActionButton } from '@/components/widgets/faceEdit/FaceActionButton';
import { FloatingControls } from '@/components/widgets/faceEdit/FloatingControls';
import { useListFaceEdit } from '@/components/widgets/faceEdit/useListFaceEdit';
import {
  NEW_ITEM,
  useOpenItem,
} from '@/components/widgets/faceEdit/useOpenItem';
import { useWidgetFaceEdit } from '@/components/widgets/faceEdit/useWidgetFaceEdit';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { UrlWidgetConfig, WidgetConfig, WidgetData } from '@/types';
import { DEFAULT_URL_COLOR, DEFAULT_URL_ICON_ID } from './icons';
import { LinkEditPopover } from './LinkEditPopover';
import { LinksFace } from './LinksFace';
import type { UrlLink } from './LinkTile';

const readLinks = (config: WidgetConfig): UrlLink[] =>
  (config as UrlWidgetConfig).urls ?? [];
const writeLinks = (urls: UrlLink[]): Partial<WidgetConfig> => ({ urls });

export const EditableLinks: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { t } = useTranslation();
  const { canEdit, editing } = useWidgetFaceEdit(widget);
  const links = readLinks(widget.config);
  const { openId, anchorRef, open, close } = useOpenItem();
  const { add, patch, remove } = useListFaceEdit<UrlLink>({
    widgetId: widget.id,
    read: readLinks,
    write: writeLinks,
    deletedMessage: t('widgets.url.linkDeleted'),
  });

  const openLink = links.find((link) => link.id === openId) ?? null;
  const showEditor = canEdit && (openId === NEW_ITEM || openLink !== null);

  const showFloatingAdd =
    canEdit &&
    links.length > 0 &&
    !widget.maximized &&
    (editing || openId === NEW_ITEM);

  const addButton = (
    <FaceActionButton
      label={t('widgetSettings.url.addLink')}
      anchor={tourAttr('url.add-link', widget.id, widget.type)}
      primary={links.length === 0}
      onOpen={(button) => open(NEW_ITEM, button)}
    />
  );

  return (
    <div className="h-full w-full">
      <LinksFace
        widget={widget}
        emptyAction={canEdit ? addButton : undefined}
        renderPencil={(link) =>
          canEdit && (editing || openId === link.id) ? (
            <EditPencil
              label={`${t('widgets.url.editLink')}: ${link.title?.trim() ? link.title : link.url}`}
              onEdit={(button) => open(link.id, button)}
              anchor={tourFieldAttr('url.edit-link', widget.type, link.id)}
            />
          ) : undefined
        }
      />
      {showFloatingAdd && (
        <FloatingControls widgetId={widget.id} side="below" hug>
          {addButton}
        </FloatingControls>
      )}
      {showEditor && (
        <LinkEditPopover
          key={openId}
          widget={widget}
          link={openLink}
          anchorRef={anchorRef}
          onClose={close}
          onDelete={openLink ? () => remove(openLink.id) : undefined}
          onSave={(draft) => {
            if (!openLink) {
              add({
                id: crypto.randomUUID(),
                ...draft,
                color: DEFAULT_URL_COLOR,
                icon: DEFAULT_URL_ICON_ID,
                shape: 'rectangle',
              });
            } else if (
              draft.title !== (openLink.title ?? '') ||
              draft.url !== openLink.url
            ) {
              patch(openLink.id, draft);
            }
          }}
        />
      )}
    </div>
  );
};

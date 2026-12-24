import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { EditPencil } from '@/components/widgets/faceEdit/EditPencil';
import { FloatingControls } from '@/components/widgets/faceEdit/FloatingControls';
import { useListFaceEdit } from '@/components/widgets/faceEdit/useListFaceEdit';
import { useWidgetFaceEdit } from '@/components/widgets/faceEdit/useWidgetFaceEdit';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { UrlWidgetConfig, WidgetConfig, WidgetData } from '@/types';
import { DEFAULT_URL_COLOR, DEFAULT_URL_ICON_ID } from './icons';
import { LinkEditPopover } from './LinkEditPopover';
import { LinksFace } from './LinksFace';
import type { UrlLink } from './LinkTile';

const NEW_LINK = 'new';

const readLinks = (config: WidgetConfig): UrlLink[] =>
  (config as UrlWidgetConfig).urls ?? [];
const writeLinks = (urls: UrlLink[]): Partial<WidgetConfig> => ({ urls });

export const EditableLinks: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { t } = useTranslation();
  const { canEdit, editing } = useWidgetFaceEdit(widget);
  const links = readLinks(widget.config);
  const [openId, setOpenId] = useState<string | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const { add, patch, remove } = useListFaceEdit<UrlLink>({
    widgetId: widget.id,
    read: readLinks,
    write: writeLinks,
    deletedMessage: t('widgets.url.linkDeleted'),
  });

  const openLink = links.find((link) => link.id === openId) ?? null;
  const open = canEdit && (openId === NEW_LINK || openLink !== null);

  const showFloatingAdd =
    canEdit &&
    links.length > 0 &&
    !widget.maximized &&
    (editing || openId === NEW_LINK);

  const openFrom = (id: string, selector: string) => {
    anchorRef.current =
      rootRef.current?.querySelector<HTMLElement>(selector) ?? null;
    setOpenId(id);
  };

  const addButton = (
    <Button
      type="button"
      variant={links.length === 0 ? 'primary' : 'outline'}
      size="sm"
      textCase="sentence"
      {...tourAttr('url.add-link', widget.id, widget.type)}
      icon={<Plus aria-hidden="true" className="h-4 w-4" />}
      className="touch-target-expand shrink-0"
      onClick={(e) => {
        e.stopPropagation();
        anchorRef.current = e.currentTarget;
        setOpenId(NEW_LINK);
      }}
    >
      {t('widgetSettings.url.addLink')}
    </Button>
  );

  return (
    <div ref={rootRef} className="h-full w-full">
      <LinksFace
        widget={widget}
        emptyAction={canEdit ? addButton : undefined}
        renderPencil={(link) =>
          canEdit && (editing || openId === link.id) ? (
            <span data-edit-link={link.id} className="flex">
              <EditPencil
                label={`${t('widgets.url.editLink')}: ${link.title?.trim() ? link.title : link.url}`}
                onEdit={() =>
                  openFrom(
                    link.id,
                    `[data-edit-link="${CSS.escape(link.id)}"] button`
                  )
                }
                anchor={tourFieldAttr('url.edit-link', widget.type, link.id)}
              />
            </span>
          ) : undefined
        }
      />
      {showFloatingAdd && (
        <FloatingControls widgetId={widget.id} side="below" hug>
          {addButton}
        </FloatingControls>
      )}
      {open && (
        <LinkEditPopover
          key={openId}
          widget={widget}
          link={openLink}
          anchorRef={anchorRef}
          onClose={() => setOpenId(null)}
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

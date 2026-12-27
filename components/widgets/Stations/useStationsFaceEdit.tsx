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
import { WIDGET_PALETTE } from '@/config/colors';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type {
  Station,
  StationsConfig,
  WidgetConfig,
  WidgetData,
} from '@/types';
import { StationEditPopover, type StationDraft } from './StationEditPopover';

const readStations = (config: WidgetConfig): Station[] =>
  [...((config as StationsConfig).stations ?? [])].sort(
    (a, b) => a.order - b.order
  );
const writeStations = (stations: Station[]): Partial<WidgetConfig> => ({
  stations: stations.map((station, order) => ({ ...station, order })),
});

const applyDraft = (station: Station, draft: StationDraft): Station => {
  const {
    description: _description,
    maxStudents: _maxStudents,
    ...rest
  } = station;
  const description = draft.description.trim();
  const maxStudents = Number(draft.maxStudents);
  return {
    ...rest,
    title: draft.title.trim() || station.title,
    ...(description ? { description } : {}),
    ...(maxStudents >= 1 ? { maxStudents } : {}),
  };
};

export const useStationsFaceEdit = (widget: WidgetData) => {
  const { t } = useTranslation();
  const { canEdit, editing } = useWidgetFaceEdit(widget);
  const { openId, anchorRef, open, close } = useOpenItem();
  const { change, remove } = useListFaceEdit<Station>({
    widgetId: widget.id,
    read: readStations,
    write: writeStations,
    deletedMessage: t('widgets.stations.stationDeleted'),
  });

  const stations = readStations(widget.config);
  const station = stations.find((s) => s.id === openId) ?? null;
  const adding = openId === NEW_ITEM;

  const addButton = canEdit ? (
    <FaceActionButton
      label={t('widgetSettings.stations.addStation')}
      anchor={tourAttr('stations.add-station', widget.id, widget.type)}
      primary={stations.length === 0}
      onOpen={(button) => open(NEW_ITEM, button)}
    />
  ) : undefined;

  const save = (draft: StationDraft) => {
    if (station) {
      change((items) =>
        items.map((s) => (s.id === station.id ? applyDraft(s, draft) : s))
      );
    } else if (draft.title.trim()) {
      change((items) => [
        ...items,
        applyDraft(
          {
            id: crypto.randomUUID(),
            title: '',
            color: WIDGET_PALETTE[items.length % WIDGET_PALETTE.length],
            order: items.length,
          },
          draft
        ),
      ]);
    }
  };

  const layer = canEdit ? (
    <>
      {stations.length > 0 && !widget.maximized && (editing || adding) && (
        <FloatingControls widgetId={widget.id} side="below" hug>
          {addButton}
        </FloatingControls>
      )}
      {(adding || station) && (
        <StationEditPopover
          key={openId}
          widget={widget}
          anchorRef={anchorRef}
          station={station}
          onSave={save}
          onDelete={remove}
          onClose={close}
        />
      )}
    </>
  ) : null;

  return {
    addButton,
    layer,
    pencil: (item: Station) =>
      canEdit && (editing || openId === item.id) ? (
        <EditPencil
          label={`${t('widgets.stations.editStation')}: ${item.title}`}
          onEdit={(button) => open(item.id, button)}
          anchor={tourFieldAttr('stations.edit-station', widget.type, item.id)}
        />
      ) : undefined,
  };
};

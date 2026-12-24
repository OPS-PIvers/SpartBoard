import { useTranslation } from 'react-i18next';
import { Pencil } from 'lucide-react';
import { FaceActionButton } from '@/components/widgets/faceEdit/FaceActionButton';
import { FloatingControls } from '@/components/widgets/faceEdit/FloatingControls';
import {
  CountdownEditPopover,
  type CountdownDraft,
} from './CountdownEditPopover';
import { useOpenItem } from '@/components/widgets/faceEdit/useOpenItem';
import { useWidgetFaceEdit } from '@/components/widgets/faceEdit/useWidgetFaceEdit';
import { tourAttr } from '@/config/tourAnchors';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import type { CountdownConfig, WidgetData } from '@/types';
import { formatStoredDate, parseLocalDateInput } from './utils';

export const useCountdownFaceEdit = (widget: WidgetData) => {
  const { t } = useTranslation();
  const { updateWidget } = useDashboardActions();
  const { canEdit, editing } = useWidgetFaceEdit(widget);
  const { openId, anchorRef, open, close } = useOpenItem();
  const config = widget.config as CountdownConfig;

  const initial: CountdownDraft = {
    title: config.title ?? '',
    startDate: formatStoredDate(config.startDate),
    eventDate: formatStoredDate(config.eventDate),
  };

  const save = (draft: CountdownDraft) => {
    const changes: Partial<CountdownConfig> = {};
    if (draft.title !== initial.title) changes.title = draft.title.trim();
    for (const key of ['startDate', 'eventDate'] as const) {
      const date =
        draft[key] === initial[key] ? null : parseLocalDateInput(draft[key]);
      if (date) changes[key] = date.toISOString();
    }
    if (Object.keys(changes).length > 0)
      updateWidget(widget.id, { config: changes });
  };

  const layer = canEdit ? (
    <>
      {!widget.maximized && (editing || openId) && (
        <FloatingControls widgetId={widget.id} side="below" hug>
          <FaceActionButton
            label={t('widgets.countdown.edit')}
            icon={<Pencil aria-hidden="true" className="h-3.5 w-3.5" />}
            anchor={tourAttr('countdown.edit', widget.id, widget.type)}
            onOpen={(button) => open(widget.id, button)}
          />
        </FloatingControls>
      )}
      {openId && (
        <CountdownEditPopover
          widget={widget}
          anchorRef={anchorRef}
          initial={initial}
          onSave={save}
          onClose={close}
        />
      )}
    </>
  ) : null;

  return {
    layer,
    title: {
      value: config.title ?? '',
      onSave:
        editing && config.title?.trim()
          ? (title: string) => updateWidget(widget.id, { config: { title } })
          : undefined,
      fieldLabel: t('widgetSettings.countdown.title'),
      editLabel: t('widgets.countdown.editTitle'),
      anchor: tourAttr('countdown.title', widget.id, widget.type),
      widgetId: widget.id,
      buttonClassName:
        '[text-align:inherit] hover:bg-slate-900/5 focus-visible:outline-2 focus-visible:outline-brand-blue-primary',
      inputStyle: { textAlign: 'center' as const },
    },
  };
};

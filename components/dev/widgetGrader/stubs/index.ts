import type { WidgetType } from '@/types';
import { customWidgetStub } from './customWidget';
import { agendaStub } from './agenda';
import { focusStub } from './focus';
import { installFakeMedia } from './media';
import { miniAppStub } from './miniApp';
import type { WidgetStub } from './types';

export type { WidgetStub } from './types';

const fakeMedia: WidgetStub = { install: installFakeMedia };

export const WIDGET_STUBS: Partial<Record<WidgetType, WidgetStub>> = {
  miniApp: miniAppStub,
  sound: fakeMedia,
  webcam: fakeMedia,
  'custom-widget': customWidgetStub,
  focus: focusStub,
  agenda: agendaStub,
};

import type { ReactNode } from 'react';
import type { PlaygroundHost } from '@/components/playground/playgroundHost';
import type { ComponentLibrary } from '@/components/playground/componentLibrary';
import { WORKING_WIDGET_PATH } from '@/components/playground/workingWidget/frameParams';

export const CHAT_WIDGET_PAGE = '/mcp-app/mcpApps/playground-widget.html';

export const appOrigin = (): string => new URL(document.baseURI).origin;

export const chatWidgetSrc = (path: string, origin: string): string =>
  path.startsWith(`${WORKING_WIDGET_PATH}?`)
    ? `${origin}${CHAT_WIDGET_PAGE}${path.slice(WORKING_WIDGET_PATH.length)}`
    : `${origin}${CHAT_WIDGET_PAGE}`;

export const canvasHost = (
  toolbarEnd: ReactNode,
  components: ComponentLibrary
): PlaygroundHost => ({
  widgetSrc: (path) => chatWidgetSrc(path, appOrigin()),
  widgetOrigin: appOrigin,
  savesPicture: false,
  canUnpack: false,
  components,
  toolbarEnd,
});

export const modelContextText = (sketchId: string, updatedAt: string): string =>
  `The admin has the sketch with sketch_id ${sketchId} open on the canvas in this chat. Their last save was at ${updatedAt}. Call get_sketch for the current version before you change it.`;

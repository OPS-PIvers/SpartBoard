// How the Playground editor runs in a Claude chat: widget Frames load from the app's hosting, saves go through the connector.
import type { ReactNode } from 'react';
import type { PlaygroundHost } from '@/components/playground/playgroundHost';
import type { ComponentLibrary } from '@/components/playground/componentLibrary';
import { WORKING_WIDGET_PATH } from '@/components/playground/workingWidget/frameParams';

/** Where vite.mcp-app.config.ts puts the chat's working widget page. */
export const CHAT_WIDGET_PAGE = '/mcp-app/mcpApps/playground-widget.html';

/** The app's own hosting: the page's base URL, set by the connector when it serves the canvas. */
export const appOrigin = (): string => new URL(document.baseURI).origin;

/** `/playground-widget?…` as the chat's widget page on the app's hosting. */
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

/** What Claude is told about the open canvas; ids and times only, never text an admin typed. */
export const modelContextText = (sketchId: string, updatedAt: string): string =>
  `The admin has the sketch with sketch_id ${sketchId} open on the canvas in this chat. Their last save was at ${updatedAt}. Call get_sketch for the current version before you change it.`;

import type {
  QRConfig,
  TextConfig,
  WidgetConnection,
  WidgetData,
} from '@/types';
import { followLeaderId } from '@/utils/connectionEngine';
import { usesLegacyToggles } from '@/utils/legacyConnections';
import { LINK_LEADER_TYPES } from '@/utils/widgetShareLinks';

const stripHtml = (html: string): string => {
  if (typeof DOMParser === 'undefined') {
    let result = html;
    let prev: string;
    do {
      prev = result;
      result = prev.replace(/<[^>]*>?/gm, '');
    } while (result !== prev);
    return result.replace(/[<>]/g, '');
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.body?.textContent || '';
};

export const getSyncedTextContent = (
  config: QRConfig,
  widgets: WidgetData[] | undefined,
  followedTextId?: string | null
): string | undefined => {
  if (followedTextId === null) return undefined;
  if (followedTextId === undefined && !config.syncWithTextWidget) {
    return undefined;
  }
  const textWidget = widgets?.find((w) =>
    followedTextId ? w.id === followedTextId : w.type === 'text'
  );
  return (textWidget?.config as TextConfig | undefined)?.content;
};

export const extractSyncedUrl = (
  rawContent: string | undefined
): string | undefined => {
  if (!rawContent) return undefined;
  return stripHtml(rawContent).trim() || undefined;
};

export const deriveSyncedUrl = (
  config: QRConfig,
  widgets: WidgetData[] | undefined,
  followedTextId?: string | null
): string | undefined =>
  extractSyncedUrl(getSyncedTextContent(config, widgets, followedTextId));

export interface QRSource {
  followedTextId: string | null | undefined;
  linkLeaderId?: string;
}

export const resolveQRSource = (
  connectionsOn: boolean,
  connections: WidgetConnection[] | undefined,
  widgets: WidgetData[],
  widgetId: string,
  config: QRConfig
): QRSource => {
  const leaderId = connectionsOn
    ? followLeaderId(connections, widgets, widgetId)
    : undefined;
  const leader = leaderId ? widgets.find((w) => w.id === leaderId) : undefined;
  if (leader && LINK_LEADER_TYPES.has(leader.type)) {
    return { followedTextId: null, linkLeaderId: leader.id };
  }
  if (leaderId) return { followedTextId: leaderId };
  if (!usesLegacyToggles(connectionsOn, config))
    return { followedTextId: null };
  const noText = connectionsOn && !widgets.some((w) => w.type === 'text');
  return { followedTextId: noText ? null : undefined };
};

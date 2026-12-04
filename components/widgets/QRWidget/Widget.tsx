import React, { useEffect, useMemo, useState } from 'react';
import { useDashboard } from '@/context/useDashboard';
import {
  WidgetData,
  QRConfig,
  QRGlobalConfig,
  FeaturePermission,
} from '@/types';
import { Link } from 'lucide-react';
import { WidgetLayout } from '../WidgetLayout';
import { useFeaturePermissions } from '@/hooks/useFeaturePermissions';
import { useWidgetBuildingId } from '@/hooks/useWidgetBuildingId';
import {
  extractSyncedUrl,
  getSyncedTextContent,
  resolveQRSource,
} from './deriveSyncedUrl';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { useWidgetShareLink } from '@/utils/widgetShareLinks';
import { hasConnectionTab } from '@/components/connections/connectionSummary';

export const QRWidget: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { activeDashboard } = useDashboard();
  const { subscribeToPermission } = useFeaturePermissions();
  const buildingId = useWidgetBuildingId(widget);
  const config = widget.config as QRConfig;
  const [permission, setPermission] = useState<FeaturePermission | null>(null);

  useEffect(() => {
    return subscribeToPermission('qr', (p) => setPermission(p));
  }, [subscribeToPermission]);

  const globalConfig = permission?.config as unknown as
    QRGlobalConfig | undefined;
  const defaults =
    globalConfig && buildingId
      ? globalConfig.buildingDefaults?.[buildingId]
      : undefined;

  const isValidHex = (hex: string) => /^[0-9a-fA-F]{6}$/.test(hex);

  // Link Repeater: derive URL live from the first Text widget when sync is enabled.
  // Derived state only — never written back to Firestore (was causing a Firestore
  // write on every dashboard mutation when sync was on).
  // Two-step memoization: cheap find runs whenever widgets array reference
  // changes, but the expensive DOMParser-based stripHtml only runs when the
  // raw text content actually changes (prevents jank during drag/resize).
  const connectionsOn = useConnectionsEnabled();
  const { followedTextId, linkLeaderId } = resolveQRSource(
    connectionsOn,
    activeDashboard?.connections,
    activeDashboard?.widgets ?? [],
    widget.id,
    config
  );
  const leaderLink = useWidgetShareLink(linkLeaderId);
  const isSynced =
    !!linkLeaderId ||
    (followedTextId !== undefined
      ? !!followedTextId
      : !!config.syncWithTextWidget);
  // The connection corner tab already marks a connected QR and sits where the pill would.
  const showsLinkedPill =
    isSynced &&
    !(
      connectionsOn &&
      hasConnectionTab(
        activeDashboard?.connections,
        activeDashboard?.widgets ?? [],
        widget.id
      )
    );
  const textWidgetContent = useMemo(
    () =>
      getSyncedTextContent(config, activeDashboard?.widgets, followedTextId),
    [config, activeDashboard?.widgets, followedTextId]
  );

  const syncedUrl = useMemo(
    () => extractSyncedUrl(textWidgetContent),
    [textWidgetContent]
  );

  // Use synced text content first, then widget config, then building defaults, then hardcoded.
  // Treat empty string as absent so nullish coalescing works correctly.
  const url =
    leaderLink ??
    syncedUrl ??
    (config.url !== '' ? config.url : undefined) ??
    defaults?.defaultUrl ??
    'https://google.com';

  const rawColor = (config.qrColor ?? defaults?.qrColor ?? '#000000').replace(
    /^#/,
    ''
  );
  const rawBgColor = (
    config.qrBgColor ??
    defaults?.qrBgColor ??
    '#ffffff'
  ).replace(/^#/, '');

  const qrColor: string = isValidHex(rawColor) ? rawColor : '000000';
  const qrBgColor: string = isValidHex(rawBgColor) ? rawBgColor : 'ffffff';

  // Use a simple public API for QR codes
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=1000x1000&data=${encodeURIComponent(
    url
  )}&color=${qrColor}&bgcolor=${qrBgColor}`;

  return (
    <WidgetLayout
      padding="p-0"
      header={
        showsLinkedPill ? (
          <div
            className="flex justify-end"
            style={{ padding: 'min(8px, 1.5cqmin)', paddingBottom: 0 }}
          >
            <div
              className="flex items-center bg-indigo-50 rounded-full border border-indigo-100 animate-in fade-in zoom-in shadow-xs"
              style={{
                gap: 'min(4px, 1cqmin)',
                paddingLeft: 'min(8px, 2cqmin)',
                paddingRight: 'min(8px, 2cqmin)',
                paddingTop: 'min(4px, 1cqmin)',
                paddingBottom: 'min(4px, 1cqmin)',
              }}
            >
              <Link
                className="text-indigo-500"
                style={{
                  width: 'min(12px, 3cqmin)',
                  height: 'min(12px, 3cqmin)',
                }}
              />
              <span
                className="font-black text-indigo-500 uppercase tracking-wide"
                style={{
                  fontSize:
                    'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                Linked
              </span>
            </div>
          </div>
        ) : undefined
      }
      content={
        <div
          className="w-full h-full flex items-center justify-center"
          style={{ padding: 'min(8px, 1.5cqmin)' }}
        >
          <div
            className="bg-white rounded-(--window-radius,0px) shadow-inner w-full h-full flex items-center justify-center border border-slate-100 overflow-hidden"
            style={{ padding: 'min(8px, 1.5cqmin)' }}
          >
            <img
              src={qrUrl}
              alt="QR Code"
              className="w-full h-full object-contain mix-blend-multiply transition-transform hover:scale-105 duration-500"
            />
          </div>
        </div>
      }
      footer={
        config.showUrl ? (
          <div
            style={{
              paddingLeft: 'min(12px, 2.5cqmin)',
              paddingRight: 'min(12px, 2.5cqmin)',
              paddingBottom: 'min(12px, 2.5cqmin)',
            }}
          >
            <div
              className="font-mono text-slate-400 break-all text-center max-w-full overflow-hidden bg-slate-50/50 rounded-lg border border-slate-100/50"
              style={{
                fontSize:
                  'calc(min(14px, 4cqmin) * var(--widget-text-scale, 1))',
                paddingTop: 'min(6px, 1.5cqmin)',
                paddingBottom: 'min(6px, 1.5cqmin)',
                paddingLeft: 'min(12px, 2.5cqmin)',
                paddingRight: 'min(12px, 2.5cqmin)',
              }}
            >
              {url}
            </div>
          </div>
        ) : undefined
      }
    />
  );
};

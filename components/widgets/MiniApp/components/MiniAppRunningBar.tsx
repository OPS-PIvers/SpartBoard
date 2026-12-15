import React from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bookmark,
  Link2,
  MoreHorizontal,
  QrCode,
  Save,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import {
  OverflowMenu,
  OverflowMenuItem,
} from '@/components/common/OverflowMenu';
import { tourTypeAttr } from '@/config/tourAnchors';

export type MiniAppRunningBarLayout = 'top' | 'bottom' | 'corner';

interface MiniAppRunningBarProps {
  layout: MiniAppRunningBarLayout;
  title: string;
  assignLabel: string;
  onLibrary?: () => void;
  onAssign?: () => void;
  onSave?: () => void;
  onAssignments?: () => void;
  onQrShare?: () => void;
  qrBusy?: boolean;
  onSaveAsWidget?: () => void;
}

const ICON = { width: 'min(14px, 4cqmin)', height: 'min(14px, 4cqmin)' };
const TEXT = 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))';
const BUTTON_STYLE: React.CSSProperties = {
  fontSize: TEXT,
  gap: 'min(6px, 1.5cqmin)',
  paddingInline: 'min(10px, 2.5cqmin)',
  paddingBlock: 'min(6px, 1.5cqmin)',
};

/** A running Mini App's Library, Assign and more, inside the widget like a library row. */
export const MiniAppRunningBar: React.FC<MiniAppRunningBarProps> = ({
  layout,
  title,
  assignLabel,
  onLibrary,
  onAssign,
  onSave,
  onAssignments,
  onQrShare,
  qrBusy,
  onSaveAsWidget,
}) => {
  const corner = layout === 'corner';
  const items: OverflowMenuItem[] = [
    ...(corner && onLibrary
      ? [
          {
            label: 'Back to library',
            icon: ArrowLeft,
            onClick: onLibrary,
            anchor: tourTypeAttr('mini-app.toolbar-library', 'miniApp'),
          },
        ]
      : []),
    ...(onAssignments
      ? [
          {
            label: 'View assignments',
            icon: BarChart3,
            onClick: onAssignments,
            anchor: tourTypeAttr('mini-app.toolbar-sessions', 'miniApp'),
          },
        ]
      : []),
    ...(onQrShare
      ? [
          {
            label: 'Share with QR code',
            icon: QrCode,
            onClick: onQrShare,
            loading: qrBusy,
            disabled: qrBusy,
            anchor: tourTypeAttr('mini-app.toolbar-qr', 'miniApp'),
          },
        ]
      : []),
    ...(onSaveAsWidget
      ? [
          {
            label: 'Save as widget',
            icon: Bookmark,
            onClick: onSaveAsWidget,
            anchor: tourTypeAttr('mini-app.toolbar-save-as-widget', 'miniApp'),
          },
        ]
      : []),
  ];

  const actions = (
    <>
      {onSave && (
        <Button
          variant="outline"
          size="sm"
          textCase="sentence"
          onClick={onSave}
          icon={<Save style={ICON} />}
          style={BUTTON_STYLE}
          className="shrink-0"
          {...tourTypeAttr('mini-app.toolbar-save', 'miniApp')}
        >
          Save to library
        </Button>
      )}
      {onAssign && (
        <Button
          variant="primary"
          size="sm"
          textCase="sentence"
          onClick={onAssign}
          icon={<Link2 style={ICON} />}
          style={BUTTON_STYLE}
          className="shrink-0"
          {...tourTypeAttr('mini-app.toolbar-student-link', 'miniApp')}
        >
          {assignLabel}
        </Button>
      )}
      {items.length > 0 && (
        <OverflowMenu
          items={items}
          ariaLabel="More actions"
          triggerTitle="More actions"
          triggerIcon={MoreHorizontal}
          iconStyle={ICON}
          triggerAnchor={tourTypeAttr('mini-app.toolbar-more', 'miniApp')}
          placement={layout === 'bottom' ? 'top-end' : 'bottom-end'}
        />
      )}
    </>
  );

  if (corner) {
    return (
      <div
        data-settings-exclude
        className="absolute z-10 flex items-center bg-white/90 backdrop-blur-md border border-slate-200/70 shadow-md rounded-xl"
        style={{
          top: 'min(8px, 2cqmin)',
          right: 'min(8px, 2cqmin)',
          gap: 'min(4px, 1cqmin)',
          padding: 'min(4px, 1cqmin)',
        }}
      >
        {actions}
      </div>
    );
  }

  return (
    <div
      data-settings-exclude
      className={`shrink-0 w-full flex items-center bg-white border-slate-200 ${
        layout === 'top' ? 'border-b' : 'border-t'
      }`}
      style={{
        gap: 'min(8px, 2cqmin)',
        padding: 'min(6px, 1.5cqmin) min(8px, 2cqmin)',
      }}
    >
      {onLibrary && (
        <Button
          variant="quiet"
          size="sm"
          textCase="sentence"
          onClick={onLibrary}
          icon={<ArrowLeft style={ICON} />}
          style={BUTTON_STYLE}
          className="shrink-0"
          title="Back to library"
          {...tourTypeAttr('mini-app.toolbar-library', 'miniApp')}
        >
          Library
        </Button>
      )}
      <span
        className="flex-1 min-w-0 truncate font-bold text-slate-700"
        style={{ fontSize: TEXT }}
        title={title}
      >
        {title}
      </span>
      {actions}
    </div>
  );
};

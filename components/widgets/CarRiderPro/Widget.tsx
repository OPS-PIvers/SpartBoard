import React from 'react';
import { WidgetData } from '@/types';
import { CarFront, ExternalLink } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { useCarRiderProConfig } from '@/components/widgets/CarRiderPro/hooks/useCarRiderProConfig';
import { Spinner } from '@/components/common/Spinner';

export const CarRiderProWidget: React.FC<{ widget: WidgetData }> = ({
  widget: _widget,
}) => {
  const { url, isLoading } = useCarRiderProConfig();

  if (isLoading) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <div className="w-full h-full flex items-center justify-center">
            <Spinner
              size="ml"
              style={{
                width: 'min(32px, 8cqmin)',
                height: 'min(32px, 8cqmin)',
              }}
              className="text-slate-300"
            />
          </div>
        }
      />
    );
  }

  const isValidUrl = url.startsWith('https://');

  if (!url || !isValidUrl) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <ScaledEmptyState
            icon={CarFront}
            title="Car Rider Pro Disabled"
            subtitle={
              !url
                ? 'Your district administrator has not configured the global login link yet.'
                : 'The configured login link is invalid or insecure.'
            }
          />
        }
      />
    );
  }

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div className="w-full h-full relative group/crp-content">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="absolute z-10 bg-white/80 backdrop-blur-xs hover:bg-white text-slate-500 hover:text-blue-500 shadow-xs border border-slate-200/50 rounded-lg transition-colors"
            style={{
              top: 'min(8px, 2cqmin)',
              right: 'min(8px, 2cqmin)',
              padding: 'min(6px, 1.5cqmin)',
            }}
            title="Open in new tab"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <ExternalLink
              style={{
                width: 'min(12px, 2.5cqmin)',
                height: 'min(12px, 2.5cqmin)',
              }}
            />
          </a>
          <iframe
            title="Car Rider Pro"
            src={url}
            className="w-full h-full border-none"
            sandbox="allow-scripts allow-forms allow-popups allow-same-origin"
          />
        </div>
      }
    />
  );
};

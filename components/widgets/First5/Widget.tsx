import React from 'react';
import { WidgetData } from '@/types';
import { ExternalLink, Sparkles } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { tourAttr } from '@/config/tourAnchors';
import { useFirst5Url } from './hooks/useFirst5Url';
import { Spinner } from '@/components/common/Spinner';

export const First5Widget: React.FC<{ widget: WidgetData }> = ({
  widget: _widget,
}) => {
  const { url, error, isLoading } = useFirst5Url();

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

  if (!url) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <ScaledEmptyState
            icon={Sparkles}
            title="First 5"
            subtitle={error ?? 'Unable to load First 5 content.'}
          />
        }
      />
    );
  }

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div className="w-full h-full relative group/first5-content">
          <a
            {...tourAttr('first5.open-link', _widget.id, _widget.type)}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="absolute z-10 bg-white/80 backdrop-blur-xs hover:bg-white text-slate-700 hover:text-blue-600 shadow-xs border border-slate-200/50 rounded-lg transition-colors"
            style={{
              top: 'min(8px, 2cqmin)',
              right: 'min(8px, 2cqmin)',
              padding: 'min(6px, 1.5cqmin)',
            }}
            title="Open in new tab"
            aria-label="Open in new tab"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <ExternalLink
              style={{
                width: 'min(16px, 4cqmin)',
                height: 'min(16px, 4cqmin)',
              }}
            />
          </a>
          <iframe
            title="First 5"
            src={url}
            className="w-full h-full border-none"
            sandbox="allow-scripts allow-forms allow-popups allow-same-origin"
          />
        </div>
      }
    />
  );
};

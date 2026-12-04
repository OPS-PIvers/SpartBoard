import React from 'react';
import { useTranslation } from 'react-i18next';
import { PreviewOptInList } from '@/components/common/PreviewOptInList';
import { tourFieldAttr } from '@/config/tourAnchors';
import { usePreviewOptIns } from '@/hooks/usePreviewOptIns';

interface WidgetPreviewOptInsProps {
  widget: { type: string };
  headingClass: string;
  className?: string;
}

// Foot of a widget's Settings tab: this widget's previews the teacher may join. Renders nothing when there are none.
export const WidgetPreviewOptIns: React.FC<WidgetPreviewOptInsProps> = ({
  widget,
  headingClass,
  className = '',
}) => {
  const { t } = useTranslation();
  const { items, setOptIn } = usePreviewOptIns(widget.type);
  if (items.length === 0) return null;
  return (
    <section
      data-testid="widget-preview-opt-ins"
      className={className}
      {...tourFieldAttr('settings.previews', widget.type, 'previews')}
    >
      <div className={headingClass}>
        {t('settings.previews.title', { defaultValue: 'Previews' })}
      </div>
      <PreviewOptInList
        items={items}
        onChange={(id, on, listed) => void setOptIn(id, on, listed)}
        shortNames
        anchorScope={widget.type}
      />
    </section>
  );
};

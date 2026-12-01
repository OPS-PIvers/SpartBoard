import React from 'react';
import { useTranslation } from 'react-i18next';
import { Users } from 'lucide-react';
import { WidgetData } from '@/types';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { tourAttr } from '@/config/tourAnchors';

interface Props {
  widget: WidgetData;
}

/** Retired Classes widget (S9): points older boards at the sidebar's Classes section. */
const ClassesWidget: React.FC<Props> = ({ widget }) => {
  const { t } = useTranslation();

  const openSidebar = () => {
    window.dispatchEvent(
      new CustomEvent('open-sidebar', { detail: { section: 'classes' } })
    );
  };

  return (
    <ScaledEmptyState
      icon={Users}
      iconClassName="text-slate-400"
      titleClassName="text-slate-600"
      title={t('sidebar.classes.movedToSidebar', {
        defaultValue: 'Classes moved to the sidebar',
      })}
      action={
        <button
          type="button"
          {...tourAttr('classes-widget.manage', widget.id, widget.type)}
          onClick={openSidebar}
          className="bg-brand-blue-primary text-white font-black uppercase tracking-widest rounded-xl hover:bg-brand-blue-dark shadow-xs transition-colors"
          style={{
            padding: 'min(10px, 2.5cqmin) min(16px, 4cqmin)',
            fontSize: 'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
            marginTop: 'min(8px, 2cqmin)',
          }}
        >
          {t('sidebar.classes.openSidebar', { defaultValue: 'Open sidebar' })}
        </button>
      }
    />
  );
};

export default ClassesWidget;

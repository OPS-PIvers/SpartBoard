// Previews: every preview an admin opened to opt in, so features with no widget have a home too.
import React from 'react';
import { useTranslation } from 'react-i18next';
import { FlaskConical } from 'lucide-react';
import { SettingsSectionHeader } from '@/components/settingsModal/SettingsSectionHeader';
import { PreviewOptInList } from '@/components/common/PreviewOptInList';
import { tourAttr } from '@/config/tourAnchors';
import { usePreviewOptIns } from '@/hooks/usePreviewOptIns';

export const PreviewsSection: React.FC = () => {
  const { t } = useTranslation();
  const { items, setOptIn } = usePreviewOptIns();
  return (
    <div className="p-5 pb-8">
      <SettingsSectionHeader
        icon={<FlaskConical className="w-4 h-4" />}
        title={t('settings.previews.title', { defaultValue: 'Previews' })}
      />
      <p className="mb-3 text-xs text-slate-600">
        {t('settings.previews.hint', {
          defaultValue:
            'Try new features before everyone else. Turn a preview off at any time.',
        })}
      </p>
      <div {...tourAttr('profile.previews-list')}>
        <PreviewOptInList
          items={items}
          onChange={(id, on, listed) => void setOptIn(id, on, listed)}
          anchorScope="profile"
        />
      </div>
    </div>
  );
};

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Footprints } from 'lucide-react';
import { GETTING_STARTED_PATH } from '@/config/gettingStarted';
import { tourAttr } from '@/config/tourAnchors';
import { useGettingStarted } from '@/hooks/useGettingStarted';
import { spaNavigate } from '@/utils/plcPath';
import { SidebarNavRow } from './SidebarNavRow';

/** The menu item below What's New; mounted only while the menu is open, so its listeners are too (D5, D16). */
export const SidebarGettingStarted: React.FC<{ onOpen: () => void }> = ({
  onOpen,
}) => {
  const { t } = useTranslation();
  const { loading, essentials, essentialsDone } = useGettingStarted();
  if (loading) return null;

  const total = essentials.length;
  const unfinished = essentialsDone < total;

  return (
    <SidebarNavRow
      {...tourAttr('sidebar.getting-started')}
      onClick={() => {
        spaNavigate(GETTING_STARTED_PATH);
        onOpen();
      }}
      icon={Footprints}
      dot={unfinished}
      label={t('sidebar.nav.gettingStarted', {
        defaultValue: 'Getting Started',
      })}
      badge={
        unfinished
          ? t('sidebar.nav.gettingStartedProgress', {
              defaultValue: '{{done}} of {{total}}',
              done: essentialsDone,
              total,
            })
          : undefined
      }
    />
  );
};

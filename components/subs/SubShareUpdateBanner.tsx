/**
 * Tells a sub their teacher pushed new boards, and lets them take them when
 * they are ready. Nothing changes until they press Reload: a teacher updating
 * mid-lesson must not wipe a running timer or a half-taken lunch count.
 */

import { Button } from '@/components/common/Button';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';

interface SubShareUpdateBannerProps {
  teacherName: string;
  onReload: () => void;
}

export const SubShareUpdateBanner: React.FC<SubShareUpdateBannerProps> = ({
  teacherName,
  onReload,
}) => {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      data-screenshot="exclude"
      className="fixed top-20 left-1/2 z-dock -translate-x-1/2 flex items-center gap-3 rounded-full bg-white border border-slate-200 shadow-xl px-4 py-2 text-sm text-slate-700"
    >
      <span>
        {t('subShare.update.available', {
          defaultValue: '{{teacher}} updated these boards.',
          teacher: teacherName,
        })}
      </span>
      <Button
        type="button"
        onClick={onReload}
        {...tourAttr('subs.update-reload')}
        textCase="sentence"
        size="xs"
        shape="pill"
        className="shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden />
        {t('subShare.update.reload', { defaultValue: 'Reload' })}
      </Button>
    </div>
  );
};

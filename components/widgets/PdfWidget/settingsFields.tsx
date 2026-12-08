import { Button } from '@/components/common/Button';
import React from 'react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import type { PdfConfig } from '@/types';
import { tourAttr } from '@/config/tourAnchors';

export const PdfCurrentDocumentField: React.FC<{
  ctx: CustomRenderCtx;
}> = ({ ctx }) => {
  const config = ctx.config as unknown as PdfConfig;

  const handleBackToLibrary = () => {
    ctx.updateConfig({
      activePdfId: null,
      activePdfUrl: null,
      activePdfName: null,
    });
  };

  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
      className="flex flex-col gap-3"
    >
      <p className="truncate text-sm font-medium text-slate-700">
        {config.activePdfName ?? ctx.t('widgetSettings.pdf.none')}
      </p>
      {config.activePdfUrl && (
        <Button
          type="button"
          onClick={handleBackToLibrary}
          variant="secondary"
          size="sm"
          fullWidth
          {...tourAttr(
            'widget-settings.pdf.switch-document',
            ctx.widget.id,
            ctx.widget.type
          )}
        >
          {ctx.t('widgetSettings.pdf.switchDocument')}
        </Button>
      )}
    </div>
  );
};

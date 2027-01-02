import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { tourTypeAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';

const STACKED_PAGE_CLASSES =
  'max-md:grid-cols-[minmax(0,1fr)]! max-md:auto-rows-max max-md:overflow-y-auto';
const LIST_DETAIL_PAGE_CLASSES =
  'max-md:grid-cols-[minmax(0,1fr)]! sm:max-md:auto-rows-max sm:max-md:overflow-y-auto max-sm:grid-rows-[minmax(0,1fr)]';
import {
  EditorModalShell,
  type EditorAutosaveConfig,
} from './EditorModalShell';

export interface EditorWorkspaceProps {
  isOpen: boolean;
  title: string;
  subtitle?: React.ReactNode;
  onTitleChange?: (next: string) => void;
  titlePlaceholder?: string;
  headerExtras?: React.ReactNode;
  headerAccent?: string;
  isDirty: boolean;
  isSaving?: boolean;
  saveLabel?: string;
  saveDisabled?: boolean;
  footerExtras?: React.ReactNode;
  onSave: () => void | Promise<void>;
  autosave?: EditorAutosaveConfig;
  incompleteNotice?: string | null;
  tourScope?: string;
  saveAnchor?: TourAnchorAttrs;
  asPage?: { backLabel: string };
  onClose: () => void;
  confirmDiscardMessage?: string;
  confirmDiscardTitle?: string;
  saveErrorMessage?: string | false;
  maxWidth?: string;
  className?: string;
  contextRatio?: number;
  contextPane: React.ReactNode;
  detailPane: React.ReactNode;
  contextPaneClassName?: string;
  overlay?: React.ReactNode;
  phoneDetail?: {
    open: boolean;
    backLabel: string;
    onBack: () => void;
  };
}

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  contextRatio = 56,
  contextPane,
  detailPane,
  contextPaneClassName = 'bg-slate-50 border-r border-slate-200',
  className = 'h-[85vh]',
  overlay,
  phoneDetail,
  ...shellProps
}) => {
  const ctxFr = Math.max(1, Math.min(99, contextRatio));
  const detailFr = 100 - ctxFr;
  const pageClasses = phoneDetail
    ? LIST_DETAIL_PAGE_CLASSES
    : STACKED_PAGE_CLASSES;

  return (
    <EditorModalShell
      {...shellProps}
      className={className}
      bodyClassName="p-0! overflow-hidden! relative"
    >
      <div
        className={`grid h-full w-full max-sm:grid-cols-[minmax(0,1fr)]! ${phoneDetail ? '' : 'max-sm:auto-rows-max max-sm:content-start max-sm:overflow-y-auto'} ${shellProps.asPage ? pageClasses : ''}`}
        style={{
          gridTemplateColumns: `minmax(0, ${ctxFr}fr) minmax(0, ${detailFr}fr)`,
        }}
      >
        <div
          className={`min-h-0 overflow-y-auto custom-scrollbar max-sm:border-r-0 ${contextPaneClassName} ${phoneDetail?.open ? 'max-sm:hidden' : ''}`}
        >
          {contextPane}
        </div>
        {phoneDetail ? (
          <div
            className={`min-h-0 overflow-y-auto custom-scrollbar bg-white max-sm:flex-col max-sm:overflow-hidden ${phoneDetail.open ? 'max-sm:flex' : 'max-sm:hidden'}`}
          >
            <div className="shrink-0 border-b border-slate-200 px-3 py-2 sm:hidden">
              <Button
                type="button"
                variant="quiet"
                textCase="sentence"
                size="sm"
                onClick={phoneDetail.onBack}
                {...(shellProps.tourScope
                  ? tourTypeAttr('editor.phone-back', shellProps.tourScope)
                  : {})}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                {phoneDetail.backLabel}
              </Button>
            </div>
            <div className="sm:contents max-sm:min-h-0 max-sm:flex-1 max-sm:overflow-y-auto">
              {detailPane}
            </div>
          </div>
        ) : (
          <div className="min-h-0 overflow-y-auto custom-scrollbar bg-white">
            {detailPane}
          </div>
        )}
      </div>
      {overlay}
    </EditorModalShell>
  );
};

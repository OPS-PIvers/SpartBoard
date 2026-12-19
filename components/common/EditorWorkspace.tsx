import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import {
  EditorModalShell,
  type EditorAutosaveConfig,
} from './EditorModalShell';

interface EditorWorkspaceProps {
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
  detailPaneClassName?: string;
  overlay?: React.ReactNode;
}

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  contextRatio = 56,
  contextPane,
  detailPane,
  contextPaneClassName = 'bg-slate-50 border-r border-slate-200',
  detailPaneClassName = 'bg-white',
  className = 'h-[85vh]',
  overlay,
  ...shellProps
}) => {
  const ctxFr = Math.max(1, Math.min(99, contextRatio));
  const detailFr = 100 - ctxFr;

  return (
    <EditorModalShell
      {...shellProps}
      className={className}
      bodyClassName="p-0! overflow-hidden! relative"
    >
      <div
        className={`grid h-full w-full ${shellProps.asPage ? 'max-md:grid-cols-[minmax(0,1fr)]! max-md:auto-rows-max max-md:overflow-y-auto' : ''}`}
        style={{
          gridTemplateColumns: `minmax(0, ${ctxFr}fr) minmax(0, ${detailFr}fr)`,
        }}
      >
        <div
          className={`min-h-0 overflow-y-auto custom-scrollbar ${contextPaneClassName}`}
        >
          {contextPane}
        </div>
        <div
          className={`min-h-0 overflow-y-auto custom-scrollbar ${detailPaneClassName}`}
        >
          {detailPane}
        </div>
      </div>
      {overlay}
    </EditorModalShell>
  );
};

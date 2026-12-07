import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowLeft, Wand2, X } from 'lucide-react';
import { EditableHeaderTitle } from '@/components/common/EditableHeaderTitle';
import { AutosaveIndicator } from '@/components/common/EditorModalShell';
import type { AutosaveStatus } from '@/hooks/useAutosave';
import { tourAttr, tourTypeAttr } from '@/config/tourAnchors';

interface EditorHeaderProps {
  title: string;
  onTitleChange: (next: string) => void;
  titleReadOnly?: boolean;
  titlePlaceholder: string;
  subtitle?: React.ReactNode;
  /** What still has to be filled in; replaces the subtitle while set. */
  notice?: string | null;
  autosaveStatus: AutosaveStatus;
  onRetrySave: () => void;
  /** Shown only when AI drafting is available (`gemini-functions` + `guided-learning-ai`). */
  onDraftWithAi?: () => void;
  /** Folder picker, device switcher and other header controls. */
  extras?: React.ReactNode;
  onOpenClassic?: () => void;
  onClose: () => void;
  /** Tighter spacing for narrow screens. */
  compact?: boolean;
  /** Page mode: a back arrow with this label replaces the close button. */
  backLabel?: string;
}

/** Studio header: editable title, save state, AI drafting and close. */
export const EditorHeader: React.FC<EditorHeaderProps> = ({
  title,
  onTitleChange,
  titleReadOnly = false,
  titlePlaceholder,
  subtitle,
  notice,
  autosaveStatus,
  onRetrySave,
  onDraftWithAi,
  extras,
  onOpenClassic,
  onClose,
  compact = false,
  backLabel,
}) => {
  const { t } = useTranslation();
  return (
    <header
      className={`flex shrink-0 items-center border-b border-slate-200 bg-white py-3 ${
        compact ? 'gap-2 px-3' : 'gap-4 px-5'
      }`}
    >
      {backLabel && (
        <button
          type="button"
          {...tourTypeAttr('editor.back', 'guided-learning')}
          onClick={onClose}
          aria-label={backLabel}
          title={backLabel}
          className="relative touch-target-expand -ml-1.5 shrink-0 rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-800"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <EditableHeaderTitle
          value={title}
          onChange={onTitleChange}
          placeholder={titlePlaceholder}
          ariaLabel={t('glStudio.titleLabel')}
          readOnly={titleReadOnly}
          tourAttrs={tourTypeAttr('editor.title', 'guided-learning')}
        />
        {notice ? (
          <div
            role="status"
            className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-amber-800"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{notice}</span>
          </div>
        ) : (
          subtitle && (
            <div className="truncate text-xs font-medium text-slate-500">
              {subtitle}
            </div>
          )
        )}
      </div>
      <AutosaveIndicator status={autosaveStatus} onRetry={onRetrySave} />
      {extras}
      {onDraftWithAi && (
        <button
          type="button"
          {...tourAttr('gl-editor.draft-ai')}
          onClick={onDraftWithAi}
          className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold uppercase tracking-wider text-slate-700 shadow-xs transition-colors hover:border-brand-blue-light"
        >
          <Wand2 className="h-4 w-4" aria-hidden="true" />
          {t('glStudio.draftWithAi')}
        </button>
      )}
      {onOpenClassic && (
        <button
          type="button"
          {...tourAttr('gl-editor.open-classic')}
          onClick={onOpenClassic}
          className="text-xs font-bold text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline"
        >
          {t('glStudio.openClassicEditor')}
        </button>
      )}
      {!backLabel && (
        <button
          type="button"
          {...tourAttr('modal.close')}
          onClick={onClose}
          aria-label={t('glStudio.close')}
          title={t('glStudio.close')}
          className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
    </header>
  );
};

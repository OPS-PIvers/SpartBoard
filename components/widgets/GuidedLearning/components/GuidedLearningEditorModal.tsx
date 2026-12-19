import { AiActionButton } from '@/components/common/AiActionButton';
import React, { useMemo, useRef, useState } from 'react';
import { Folder as FolderIcon, Inbox, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  GuidedLearningSet,
  GuidedLearningSetMetadata,
  GuidedLearningStep,
  LibraryFolder,
} from '@/types';
import { EditorWorkspace } from '@/components/common/EditorWorkspace';
import { FolderPickerPopover } from '@/components/common/library/FolderPickerPopover';
import { useAuth } from '@/context/useAuth';
import {
  GuidedLearningEditorContextPane,
  GuidedLearningEditorDetailPane,
} from './GuidedLearningEditor';
import {
  STUDIO_STEP_FIELDS,
  useSetDraftPersistence,
} from './useSetDraftPersistence';
import { useGuidedLearningEditorState } from './useGuidedLearningEditorState';
import { GuidedLearningAIGenerator } from './GuidedLearningAIGenerator';
import type { GuidedLearningSaveGuard } from '../utils/saveConflict';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';

interface GuidedLearningEditorModalProps {
  isOpen: boolean;
  set: GuidedLearningSet | null;
  meta: GuidedLearningSetMetadata | null;
  onClose: () => void;
  onSave: (
    set: GuidedLearningSet,
    driveFileId?: string,
    guard?: GuidedLearningSaveGuard
  ) => Promise<void>;
  onAiGenerated?: (set: GuidedLearningSet) => void;
  folders?: LibraryFolder[];
  folderId?: string | null;
  onFolderChange?: (folderId: string | null) => void;
}

const stepUsesStudioFeatures = (step: GuidedLearningStep): boolean =>
  STUDIO_STEP_FIELDS.some((key) => step[key] !== undefined);

export const GuidedLearningEditorModal: React.FC<
  GuidedLearningEditorModalProps
> = ({
  isOpen,
  set,
  meta,
  onClose,
  onSave,
  onAiGenerated,
  folders,
  folderId,
  onFolderChange,
}) => {
  const { t } = useTranslation();
  const { canAccessFeature } = useAuth();
  const [showAiGen, setShowAiGen] = useState(false);

  const canUseAi =
    !!onAiGenerated &&
    canAccessFeature('gemini-functions') &&
    canAccessFeature('guided-learning-ai');

  const [prevSet, setPrevSet] = useState<GuidedLearningSet | null>(set);
  if (set !== prevSet) {
    setPrevSet(set);
    setShowAiGen(false);
  }

  const editorState = useGuidedLearningEditorState({
    existingSet: set,
    existingMeta: meta,
    folders,
    folderId,
    onFolderChange,
  });

  const {
    saving,
    isDirty,
    draftToken,
    incompleteNotice,
    persistDraft,
    closeEditor,
  } = useSetDraftPersistence({
    isOpen,
    set,
    editorState,
    onSave,
    driveFileId: meta?.driveFileId,
    loadedUpdatedAt: meta?.updatedAt,
    onClose,
  });

  const usesStudioFeatures = editorState.steps.some(stepUsesStudioFeatures);

  const headerTitleValue = editorState.title;
  const titlePlaceholder = set?.title ? 'Edit Set' : 'Set title…';

  const stepCount = editorState.steps.length;

  const folderButtonRef = useRef<HTMLButtonElement>(null);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const folderPickerEnabled = Boolean(folders && onFolderChange);
  const currentFolder =
    folderPickerEnabled && folderId != null
      ? (folders?.find((f) => f.id === folderId) ?? null)
      : null;
  const folderTooltip =
    folderId == null
      ? 'No folder'
      : currentFolder
        ? `Folder: ${currentFolder.name}`
        : 'Folder not found';

  const subtitle = useMemo(
    () => (
      <span>
        {stepCount} {stepCount === 1 ? 'step' : 'steps'}
      </span>
    ),
    [stepCount]
  );
  const headerExtras = useMemo(
    () =>
      folderPickerEnabled ? (
        <button
          {...tourAttr('gl-editor.folder')}
          ref={folderButtonRef}
          type="button"
          onClick={() => setFolderPickerOpen((v) => !v)}
          title={folderTooltip}
          aria-label={folderTooltip}
          aria-expanded={folderPickerOpen}
          aria-haspopup="dialog"
          className={`inline-flex items-center justify-center rounded-lg p-2 transition-colors hover:bg-white/15 hover:text-white ${
            folderId != null ? 'text-white' : 'text-white/80'
          }`}
        >
          {folderId == null ? (
            <Inbox className="h-5 w-5" />
          ) : (
            <FolderIcon className="h-5 w-5" />
          )}
        </button>
      ) : null,
    [folderPickerEnabled, folderTooltip, folderPickerOpen, folderId]
  );
  const footerExtras = useMemo(
    () =>
      canUseAi ? (
        <AiActionButton
          size="md"
          anchor={tourAttr('gl-editor.draft-ai')}
          onClick={() => setShowAiGen(true)}
          title="Generate with AI (Admin)"
        />
      ) : null,
    [canUseAi]
  );

  if (!set) return null;

  return (
    <>
      <EditorWorkspace
        headerAccent={LIBRARY_HEADER_ACCENTS['guided-learning']}
        key={set.id}
        isOpen={isOpen}
        title={headerTitleValue}
        onTitleChange={editorState.setTitle}
        titlePlaceholder={titlePlaceholder}
        subtitle={subtitle}
        headerExtras={headerExtras}
        isDirty={isDirty}
        isSaving={saving}
        onSave={persistDraft}
        autosave={{
          draftToken,
          resetKey: set?.id,
          enabled: editorState.imageUrls.length > 0 && !editorState.uploading,
        }}
        onClose={closeEditor}
        saveLabel="Save Set"
        incompleteNotice={incompleteNotice}
        saveDisabled={
          !editorState.title.trim() ||
          editorState.imageUrls.length === 0 ||
          editorState.uploading
        }
        footerExtras={footerExtras}
        className="h-[90vh]"
        contextRatio={58}
        contextPane={<GuidedLearningEditorContextPane state={editorState} />}
        detailPane={
          <>
            {usesStudioFeatures && (
              <p
                role="note"
                className="flex items-start gap-2 border-b border-slate-200 px-4 py-2.5 text-xs text-slate-600"
              >
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {t('glStudio.classicEditorNotice')}
              </p>
            )}
            <GuidedLearningEditorDetailPane state={editorState} />
          </>
        }
        overlay={
          showAiGen && canUseAi ? (
            <GuidedLearningAIGenerator
              mediaHome="storage"
              onClose={() => setShowAiGen(false)}
              onGenerated={(generated) => {
                setShowAiGen(false);
                onAiGenerated?.(generated);
              }}
            />
          ) : null
        }
      />
      {folderPickerEnabled && folderPickerOpen && (
        <FolderPickerPopover
          variant="popover"
          anchorRef={folderButtonRef}
          folders={folders ?? []}
          selectedFolderId={folderId ?? null}
          onSelect={(next) => onFolderChange?.(next)}
          onClose={() => setFolderPickerOpen(false)}
          title="Select folder"
          rootAnchor={tourAttr('gl-folder-picker.root')}
          rowAnchor={(id) =>
            tourFieldAttr('gl-folder-picker.folder', 'guided-learning', id)
          }
        />
      )}
    </>
  );
};

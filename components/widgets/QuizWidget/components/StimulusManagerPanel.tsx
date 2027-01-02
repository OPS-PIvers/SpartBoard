import { Button } from '@/components/common/Button';
import {
  tourFieldAttr,
  tourTypeAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import React, { useCallback, useContext, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Calculator,
  ChevronDown,
  ChevronRight,
  FileText,
  Link2,
  Paperclip,
  Shuffle,
  Trash2,
  Upload,
  Volume2,
  ListPlus,
} from 'lucide-react';
import type {
  QuizStimulus,
  QuizStimulusPaperPlacement,
  QuizStimulusType,
} from '@/types';
import {
  STIMULUS_TYPE_LABELS,
  detectStimulusTypeFromFile,
  detectStimulusTypeFromUrl,
  isPlayLimitedType,
  questionsUsingModifiedStimulus,
  questionsUsingStimulus,
  stimulusPickerTitle,
  stimulusMediaUrl,
} from '@/utils/quizStimuli';
import { blobImageSize, urlImageSize } from '@/utils/imageSize';
import { extractGoogleFileId } from '@/utils/urlHelpers';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { useGooglePicker } from '@/hooks/useGooglePicker';
import { useFilesDrop } from '@/hooks/useFileDrop';
import {
  FileSourceButtons as SharedFileSourceButtons,
  UrlAddRow as SharedUrlAddRow,
  fileAddButtonClass as fileButtonClass,
} from '@/components/common/fileAdd/FileAddSources';
import {
  isImageFile,
  usePasteFiles,
} from '@/components/common/fileAdd/usePasteFiles';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { extractStimulusReadAloudText } from '@/utils/quizReadAloudApi';
import type { QuizEditorController } from './useQuizEditorState';
import { PromptFooterToggle } from './QuestionFields';
import { MetaItem, metaValueClass } from '@/components/common/MetaField';
import { PromptFooterContext } from './questionFieldContexts';
import { StimulusTabFields } from './StimulusTabFields';
import { CalculatorKindControl } from './CalculatorKindControl';
import { StimulusPickerModal } from './StimulusPickerModal';
import { PassageEditor } from './PassageEditor';
import { PassageStructureButton } from './PassageStructureButton';
import {
  copyDriveAsset,
  driveViewUrl,
  uploadDriveAsset,
} from '@/utils/driveAssetUpload';
import { useImageCompression } from '@/hooks/useImageCompression';
import { PICKER_ADD, initialPickerSelection } from './stimulusPickerSelection';
import {
  StimulusTourTypeContext,
  type SharedEditorTourType,
} from './stimulusTourType';
import { Checkbox } from '@/components/common/Checkbox';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';

export type StimulusListState = Pick<
  QuizEditorController,
  'stimuli' | 'addStimulus' | 'updateStimulus' | 'deleteStimulus'
>;

const attachTargetsOf = (
  state: StimulusListState | QuizEditorController
): QuizEditorController | null => ('questions' in state ? state : null);

const CHOOSE_FILE = {
  quiz: tourTypeAttr('quiz-stimuli.choose-file', 'quiz'),
  writing: tourTypeAttr('quiz-stimuli.choose-file', 'writing'),
};
const CHOOSE_DRIVE = {
  quiz: tourTypeAttr('quiz-stimuli.choose-drive', 'quiz'),
  writing: tourTypeAttr('quiz-stimuli.choose-drive', 'writing'),
};
const URL_INPUT = {
  quiz: tourTypeAttr('quiz-stimuli.url-input', 'quiz'),
  writing: tourTypeAttr('quiz-stimuli.url-input', 'writing'),
};
const URL_ADD = {
  quiz: tourTypeAttr('quiz-stimuli.url-add', 'quiz'),
  writing: tourTypeAttr('quiz-stimuli.url-add', 'writing'),
};
const ADD_PASSAGE = {
  quiz: tourTypeAttr('quiz-stimuli.add-passage', 'quiz'),
  writing: tourTypeAttr('quiz-stimuli.add-passage', 'writing'),
};
const READ_ALOUD_TOGGLE = {
  quiz: tourTypeAttr('quiz-stimuli.read-aloud-toggle', 'quiz'),
  writing: tourTypeAttr('quiz-stimuli.read-aloud-toggle', 'writing'),
};
const READ_ALOUD_TEXT = {
  quiz: tourTypeAttr('quiz-stimuli.read-aloud-text', 'quiz'),
  writing: tourTypeAttr('quiz-stimuli.read-aloud-text', 'writing'),
};
const READ_ALOUD_EXTRACT = {
  quiz: tourTypeAttr('quiz-stimuli.read-aloud-extract', 'quiz'),
  writing: tourTypeAttr('quiz-stimuli.read-aloud-extract', 'writing'),
};
const READ_ALOUD_CLEAR = {
  quiz: tourTypeAttr('quiz-stimuli.read-aloud-clear', 'quiz'),
  writing: tourTypeAttr('quiz-stimuli.read-aloud-clear', 'writing'),
};

const inputClass =
  'w-full bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 focus:border-brand-blue-primary px-3 py-2 text-sm';

const TYPE_BADGE: Record<QuizStimulusType, string> = {
  image: 'bg-emerald-100 text-emerald-700',
  pdf: 'bg-red-100 text-red-700',
  audio: 'bg-amber-100 text-amber-800',
  video: 'bg-blue-100 text-blue-700',
  youtube: 'bg-rose-100 text-rose-700',
  'gdoc-embed': 'bg-cyan-100 text-cyan-800',
  text: 'bg-slate-200 text-slate-700',
  'word-bank': 'bg-sky-100 text-sky-800',
  calculator: 'bg-teal-100 text-teal-700',
};

const STIMULUS_ACCEPT = 'image/*,audio/*,video/*,application/pdf,.pdf';

const MAX_STIMULUS_BYTES = 200 * 1024 * 1024;

function useStimulusIntake(state: StimulusListState) {
  const { driveService, userDomain } = useGoogleDrive();
  const compressImage = useImageCompression();
  const { openPicker } = useGooglePicker();
  const { ensureGoogleScope } = useAuth();
  const { showAlert } = useDialog();
  const [busy, setBusy] = useState(false);

  const shareCopy = useCallback(
    async (fileId: string, name: string): Promise<string | null> => {
      if (!driveService) return null;
      try {
        const copy = await copyDriveAsset(driveService, {
          fileId,
          name: `stimulus-${Date.now()}-${name.replace(/[^\w.-]+/g, '_')}`,
          folder: 'Assets/QuizStimuli',
          audience: 'anyone',
        });
        return copy.id;
      } catch {
        await showAlert(
          "Couldn't update sharing (you may not own this file). Make sure it's set to \"anyone with the link\" in Drive, or students won't see it.",
          { variant: 'warning' }
        );
        return null;
      }
    },
    [driveService, showAlert]
  );

  const { updateStimulus } = state;
  const recordImageSize = useCallback(
    (stimulus: QuizStimulus) => {
      if (stimulus.type !== 'image') return;
      void urlImageSize(stimulusMediaUrl(stimulus)).then((size) => {
        if (size) updateStimulus(stimulus.id, size);
      });
    },
    [updateStimulus]
  );

  const addFromFile = useCallback(
    async (file: File): Promise<QuizStimulus | null> => {
      const type = detectStimulusTypeFromFile(file);
      if (!type) {
        await showAlert(
          `"${file.name}" isn't a supported stimulus. Use an image, audio, video, or PDF file.`,
          { variant: 'warning' }
        );
        return null;
      }
      if (file.size > MAX_STIMULUS_BYTES) {
        await showAlert(
          `"${file.name}" is too large (max ${Math.round(MAX_STIMULUS_BYTES / 1024 / 1024)}MB).`,
          { variant: 'warning' }
        );
        return null;
      }
      if (!driveService) {
        await showAlert(
          'Connect Google Drive to upload files — you can still paste a URL instead.',
          { variant: 'warning' }
        );
        return null;
      }
      setBusy(true);
      try {
        const upload = await compressImage(file);
        const driveFile = await uploadDriveAsset(driveService, {
          blob: upload,
          name: `stimulus-${Date.now()}-${upload.name.replace(/[^\w.-]+/g, '_')}`,
          folder: 'Assets/QuizStimuli',
          audience: 'anyone',
        });
        const stimulus: QuizStimulus = {
          id: crypto.randomUUID(),
          type,
          url: driveViewUrl(driveFile.id),
          driveFileId: driveFile.id,
          label: file.name,
          ...(type === 'image' ? await blobImageSize(upload) : undefined),
        };
        state.addStimulus(stimulus);
        return stimulus;
      } catch (err) {
        await showAlert(
          err instanceof Error ? err.message : 'Upload failed. Try again.',
          { variant: 'error' }
        );
        return null;
      } finally {
        setBusy(false);
      }
    },
    [driveService, showAlert, state, compressImage]
  );

  const addFromUrl = useCallback(
    async (rawUrl: string, label?: string): Promise<QuizStimulus | null> => {
      const url = rawUrl.trim();
      if (!url) return null;
      const type = detectStimulusTypeFromUrl(url);
      const driveFileId =
        /(?:drive|docs)\.google\.com\//.test(url) && type !== 'gdoc-embed'
          ? (extractGoogleFileId(url) ?? undefined)
          : undefined;
      setBusy(true);
      try {
        const copyId = driveFileId
          ? await shareCopy(driveFileId, label ?? driveFileId)
          : null;
        const fileId = copyId ?? driveFileId;
        const stimulus: QuizStimulus = {
          id: crypto.randomUUID(),
          type,
          url: copyId ? `https://drive.google.com/file/d/${copyId}/view` : url,
          ...(fileId ? { driveFileId: fileId } : {}),
          label: label ?? url.replace(/^https?:\/\//, '').slice(0, 60),
        };
        state.addStimulus(stimulus);
        recordImageSize(stimulus);
        return stimulus;
      } finally {
        setBusy(false);
      }
    },
    [shareCopy, state, recordImageSize]
  );

  const addFromDrive = useCallback(async (): Promise<QuizStimulus | null> => {
    let picked;
    try {
      const token = await ensureGoogleScope('drive.file', {
        interactive: true,
      });
      if (!token) {
        throw new Error('Google Drive access is required. Sign in again.');
      }
      picked = await openPicker({ mode: 'stimuli', token });
    } catch (err) {
      await showAlert(
        err instanceof Error ? err.message : 'Could not open Google Drive.',
        { variant: 'error' }
      );
      return null;
    }
    if (!picked) return null;
    if (picked.mimeType === 'application/vnd.google-apps.document') {
      return addFromUrl(
        `https://docs.google.com/document/d/${picked.id}/edit`,
        picked.name
      );
    }
    if (picked.mimeType === 'application/vnd.google-apps.presentation') {
      return addFromUrl(
        `https://docs.google.com/presentation/d/${picked.id}/edit`,
        picked.name
      );
    }
    const type = detectStimulusTypeFromFile(
      new File([], picked.name, { type: picked.mimeType })
    );
    if (!type) {
      await showAlert(
        `"${picked.name}" isn't a supported stimulus. Use an image, audio, video, or PDF file.`,
        { variant: 'warning' }
      );
      return null;
    }
    setBusy(true);
    try {
      const fileId = (await shareCopy(picked.id, picked.name)) ?? picked.id;
      const stimulus: QuizStimulus = {
        id: crypto.randomUUID(),
        type,
        url: `https://drive.google.com/file/d/${fileId}/view`,
        driveFileId: fileId,
        label: picked.name,
      };
      state.addStimulus(stimulus);
      recordImageSize(stimulus);
      return stimulus;
    } finally {
      setBusy(false);
    }
  }, [
    ensureGoogleScope,
    openPicker,
    addFromUrl,
    shareCopy,
    showAlert,
    state,
    recordImageSize,
  ]);

  void userDomain;

  const addPassage = useCallback((): QuizStimulus => {
    const stimulus: QuizStimulus = {
      id: crypto.randomUUID(),
      type: 'text',
      url: '',
      text: '',
      label: 'Text',
      readAloudSource: 'text',
    };
    state.addStimulus(stimulus);
    return stimulus;
  }, [state]);

  const addWordBank = useCallback((): QuizStimulus => {
    const stimulus: QuizStimulus = {
      id: crypto.randomUUID(),
      type: 'word-bank',
      url: '',
      text: '',
      label: 'Word bank',
    };
    state.addStimulus(stimulus);
    return stimulus;
  }, [state]);

  const addCalculator = useCallback((): QuizStimulus => {
    const stimulus: QuizStimulus = {
      id: crypto.randomUUID(),
      type: 'calculator',
      url: '',
      calculator: 'graphing',
      label: 'Calculator',
    };
    state.addStimulus(stimulus);
    return stimulus;
  }, [state]);

  return {
    addFromFile,
    addFromUrl,
    addFromDrive,
    addPassage,
    addWordBank,
    addCalculator,
    busy,
  };
}

type StimulusIntake = ReturnType<typeof useStimulusIntake>;

async function addFiles(
  addFromFile: StimulusIntake['addFromFile'],
  files: File[],
  onAdded?: (s: QuizStimulus) => void
): Promise<void> {
  for (const file of files) {
    const added = await addFromFile(file);
    if (added) onAdded?.(added);
  }
}

const FileSourceButtons: React.FC<{
  intake: StimulusIntake;
  onAdded?: (s: QuizStimulus) => void;
  compact?: boolean;
}> = ({ intake, onAdded, compact = false }) => {
  const tourType = useContext(StimulusTourTypeContext);
  return (
    <SharedFileSourceButtons
      onFiles={(files) => void addFiles(intake.addFromFile, files, onAdded)}
      onDrive={() =>
        void intake.addFromDrive().then((added) => {
          if (added) onAdded?.(added);
        })
      }
      busy={intake.busy}
      accept={STIMULUS_ACCEPT}
      compact={compact}
      inputTestId="stimulus-file-input"
      anchors={{
        file: compact ? undefined : CHOOSE_FILE[tourType],
        drive: compact ? undefined : CHOOSE_DRIVE[tourType],
      }}
    />
  );
};

const UrlAddRow: React.FC<{
  onAdd: (url: string) => Promise<unknown>;
  busy: boolean;
  anchored?: boolean;
}> = ({ onAdd, busy, anchored = false }) => {
  const tourType = useContext(StimulusTourTypeContext);
  return (
    <SharedUrlAddRow
      onAdd={onAdd}
      busy={busy}
      anchors={{
        input: anchored ? URL_INPUT[tourType] : undefined,
        add: anchored ? URL_ADD[tourType] : undefined,
      }}
    />
  );
};

export const StimulusManagerPanel: React.FC<{
  state: StimulusListState | QuizEditorController;
  readAloudAvailable?: boolean;
  calculatorAvailable?: boolean;
  wordBankAvailable?: boolean;
  tourWidgetType?: SharedEditorTourType;
}> = ({
  state,
  readAloudAvailable = false,
  calculatorAvailable = false,
  wordBankAvailable = false,
  tourWidgetType = 'quiz',
}) => {
  const { stimuli } = state;
  const attach = attachTargetsOf(state);
  const intake = useStimulusIntake(state);
  const { addFromFile } = intake;
  const onFiles = useCallback(
    (files: File[]) => void addFiles(addFromFile, files),
    [addFromFile]
  );
  const drop = useFilesDrop(onFiles, intake.busy);
  usePasteFiles(onFiles, intake.busy);

  return (
    <StimulusTourTypeContext.Provider value={tourWidgetType}>
      <div className="flex-1 overflow-y-auto custom-scrollbar bg-slate-50 px-5 py-4 space-y-4">
        <div className="space-y-2">
          <div
            {...drop.dropProps}
            data-testid="stimulus-drop-zone"
            className={`flex flex-col items-center gap-2.5 rounded-lg border-2 border-dashed px-4 py-4 transition-colors ${
              drop.dragging
                ? 'border-brand-blue-primary bg-brand-blue-lighter'
                : 'border-slate-300 bg-white'
            }`}
          >
            <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-600">
              {intake.busy ? (
                <Spinner size="sm" />
              ) : (
                <Upload className="h-4 w-4" aria-hidden />
              )}
              {drop.dragging ? 'Drop it here' : 'Drag a file or paste an image'}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <FileSourceButtons intake={intake} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => intake.addPassage()}
              {...ADD_PASSAGE[tourWidgetType]}
              disabled={intake.busy}
              variant="outline"
              textCase="sentence"
              className="shrink-0"
            >
              <FileText className="w-4 h-4" />
              Add text
            </Button>
            {wordBankAvailable && (
              <Button
                type="button"
                onClick={() => intake.addWordBank()}
                {...tourTypeAttr('quiz-stimuli.add-word-bank', 'quiz')}
                disabled={intake.busy}
                variant="outline"
                textCase="sentence"
                className="shrink-0"
              >
                <ListPlus className="w-4 h-4" />
                Add a word bank
              </Button>
            )}
            {calculatorAvailable && (
              <Button
                type="button"
                onClick={() => intake.addCalculator()}
                {...tourTypeAttr('quiz-stimuli.add-calculator', 'quiz')}
                disabled={intake.busy}
                variant="outline"
                textCase="sentence"
                className="shrink-0"
              >
                <Calculator className="w-4 h-4" />
                Add a calculator
              </Button>
            )}
            <div className="flex-1 min-w-[18rem]">
              <UrlAddRow
                onAdd={intake.addFromUrl}
                busy={intake.busy}
                anchored
              />
            </div>
          </div>
        </div>

        {stimuli.length === 0 ? (
          <div className="text-center text-slate-500 text-sm py-6 border-2 border-dashed border-slate-300 rounded-lg bg-white">
            No stimuli yet.
          </div>
        ) : (
          <div className="space-y-2">
            {stimuli.map((s, index) => (
              <StimulusCard
                key={s.id}
                index={index + 1}
                stimulus={s}
                state={state}
                attach={attach}
                readAloudAvailable={readAloudAvailable}
              />
            ))}
          </div>
        )}
        {attach && attach.questions.length === 0 && stimuli.length > 0 && (
          <p className="text-xs text-slate-500">
            Add questions to assign these stimuli.
          </p>
        )}
      </div>
    </StimulusTourTypeContext.Provider>
  );
};

const SOURCE_LABEL_KEY: Record<
  Exclude<NonNullable<QuizStimulus['readAloudSource']>, 'text'>,
  string
> = {
  'pdf-text': 'quizReadAloud.sourcePdfText',
  ocr: 'quizReadAloud.sourceOcr',
  edited: 'quizReadAloud.sourceEdited',
};

const ReadAloudTextRow: React.FC<{
  stimulus: QuizStimulus;
  onChange: (updates: Partial<QuizStimulus>) => void;
}> = ({ stimulus: s, onChange }) => {
  const { t } = useTranslation();
  const tourType = useContext(StimulusTourTypeContext);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'needs-manual' | 'failed' | null>(null);
  const text = s.readAloudText ?? '';
  const source = s.readAloudSource === 'text' ? 'edited' : s.readAloudSource;
  const badge = text
    ? t(SOURCE_LABEL_KEY[source ?? 'edited'])
    : t('quizReadAloud.sourceNone', 'None');

  const extract = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await extractStimulusReadAloudText({
        stimulusId: s.id,
        type: s.type === 'pdf' ? 'pdf' : 'image',
        ...(s.driveFileId ? { driveFileId: s.driveFileId } : { url: s.url }),
      });
      if (res.source === 'needs-manual' || !res.text) {
        setNotice('needs-manual');
        return;
      }
      onChange({ readAloudText: res.text, readAloudSource: res.source });
    } catch {
      setNotice('failed');
    } finally {
      setBusy(false);
    }
  };
  const clear = () => {
    setNotice(null);
    onChange({ readAloudText: undefined, readAloudSource: undefined });
  };

  return (
    <div className="rounded-lg border border-slate-200">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        {...READ_ALOUD_TOGGLE[tourType]}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs font-bold text-slate-600 hover:bg-slate-50"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        )}
        <Volume2 className="h-3.5 w-3.5" aria-hidden />
        <span className="flex-1">
          {t('quizReadAloud.stimulusText', 'Read-aloud text')}
        </span>
        <span
          data-testid="read-aloud-source-badge"
          className={`rounded px-1.5 py-0.5 text-xxs font-bold uppercase tracking-wider ${
            text
              ? 'bg-brand-blue-lighter text-brand-blue-primary'
              : 'bg-slate-100 text-slate-500'
          }`}
        >
          {badge}
        </span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-slate-100 px-2.5 pb-2.5 pt-2">
          <textarea
            aria-label={t('quizReadAloud.stimulusText', 'Read-aloud text')}
            value={text}
            rows={5}
            disabled={busy}
            {...READ_ALOUD_TEXT[tourType]}
            onChange={(e) => {
              const next = e.target.value;
              if (next.trim()) {
                onChange({ readAloudText: next, readAloudSource: 'edited' });
              } else {
                onChange({
                  readAloudText: undefined,
                  readAloudSource: undefined,
                });
              }
            }}
            placeholder={t(
              'quizReadAloud.stimulusTextPlaceholder',
              'Text students hear for this stimulus'
            )}
            className={`${inputClass} resize-y text-sm`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => void extract()}
              {...READ_ALOUD_EXTRACT[tourType]}
              disabled={busy}
              isLoading={busy}
              textCase="sentence"
              size="sm"
            >
              {t('quizReadAloud.extract', 'Extract text')}
            </Button>
            <button
              type="button"
              onClick={clear}
              {...READ_ALOUD_CLEAR[tourType]}
              disabled={busy || !text}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              {t('quizReadAloud.clear', 'Clear')}
            </button>
            <span className="text-xs text-slate-500">
              {t(
                'quizReadAloud.readingHelp',
                'Leave empty on reading assessments.'
              )}
            </span>
          </div>
          {notice && (
            <p role="status" className="text-xs text-amber-700">
              {notice === 'needs-manual'
                ? t(
                    'quizReadAloud.needsManual',
                    "Couldn't extract text automatically. Paste or type it here."
                  )
                : t(
                    'quizReadAloud.extractFailed',
                    'Text extraction failed. Try again.'
                  )}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const StimulusCard: React.FC<{
  stimulus: QuizStimulus;
  index: number;
  state: StimulusListState;
  attach: QuizEditorController | null;
  readAloudAvailable: boolean;
}> = ({ stimulus: s, index, state, attach, readAloudAvailable }) => {
  const { updateStimulus, deleteStimulus } = state;
  const questions = attach?.questions ?? [];
  const bankSlots = attach?.bankSlots ?? [];
  const tourType = useContext(StimulusTourTypeContext);
  const [open, setOpen] = useState(false);
  const covered = questionsUsingStimulus(questions, s.id);
  const coveredSlots = bankSlots.filter((slot) =>
    slot.stimulusIds?.includes(s.id)
  );
  const targetCount = questions.length + bankSlots.length;
  const coveredCount = covered.length + coveredSlots.length;
  const allAttached = targetCount > 0 && coveredCount === targetCount;

  return (
    <div className="bg-white border border-slate-200 rounded-lg">
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={open ? 'Collapse stimulus' : 'Expand stimulus'}
          {...tourFieldAttr(
            'quiz-stimuli.card-expand',
            tourType,
            String(index)
          )}
          className="text-slate-400 hover:text-slate-600 p-0.5"
        >
          {open ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronRight className="w-4 h-4" />
          )}
        </button>
        <span
          className={`shrink-0 px-1.5 py-0.5 rounded-sm text-xxs font-bold uppercase tracking-wider ${TYPE_BADGE[s.type]}`}
        >
          {STIMULUS_TYPE_LABELS[s.type]}
        </span>
        <input
          type="text"
          value={s.label}
          onChange={(e) => updateStimulus(s.id, { label: e.target.value })}
          placeholder="Label (only you see this)"
          {...tourFieldAttr('quiz-stimuli.card-label', tourType, String(index))}
          className="flex-1 min-w-0 -mx-1 px-1 bg-transparent border-0 text-sm text-slate-800 placeholder:text-slate-400 rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
        />
        {attach && (
          <span className="shrink-0 text-xxs text-slate-500 tabular-nums">
            {coveredCount === 0
              ? 'unassigned'
              : allAttached
                ? 'all questions'
                : [
                    covered.length > 0 &&
                      `${covered.length} question${covered.length === 1 ? '' : 's'}`,
                    coveredSlots.length > 0 &&
                      `${coveredSlots.length} bank draw${coveredSlots.length === 1 ? '' : 's'}`,
                  ]
                    .filter(Boolean)
                    .join(', ')}
          </span>
        )}
        <IconButton
          icon={<Trash2 className="w-3.5 h-3.5" />}
          label="Delete stimulus"
          variant="danger-hover"
          size="xs"
          shape="tight"
          onClick={() => deleteStimulus(s.id)}
          {...tourFieldAttr(
            'quiz-stimuli.card-delete',
            tourType,
            String(index)
          )}
        />
      </div>
      {open && (
        <div className="px-3 pb-3 pt-1 border-t border-slate-100 space-y-3">
          {s.type === 'text' && s.passage ? (
            <PassageEditor
              passage={s.passage}
              tourType={tourType}
              onChange={(updates) => updateStimulus(s.id, updates)}
              onRemoveStructure={() =>
                updateStimulus(s.id, { passage: undefined })
              }
            />
          ) : s.type === 'text' ? (
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                tone="secondary"
                space="xs"
                htmlFor={`passage-${s.id}`}
              >
                Text
              </SectionLabel>
              <textarea
                id={`passage-${s.id}`}
                {...tourFieldAttr(
                  'quiz-stimuli.passage-text',
                  tourType,
                  String(index)
                )}
                value={s.text ?? ''}
                onChange={(e) => updateStimulus(s.id, { text: e.target.value })}
                rows={6}
                placeholder="Paste or type the text students will read."
                className="w-full px-2.5 py-2 border-2 border-slate-200 rounded-lg text-sm text-slate-800 focus:outline-hidden focus:border-brand-blue-primary/50"
              />
              <PassageStructureButton
                stimulus={s}
                tourType={tourType}
                onChange={(updates) => updateStimulus(s.id, updates)}
              />
            </div>
          ) : s.type === 'word-bank' ? (
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                tone="secondary"
                space="xs"
                htmlFor={`wordbank-${s.id}`}
              >
                Word bank
              </SectionLabel>
              <textarea
                id={`wordbank-${s.id}`}
                {...tourFieldAttr(
                  'quiz-stimuli.word-bank-text',
                  tourType,
                  String(index)
                )}
                value={s.text ?? ''}
                onChange={(e) => updateStimulus(s.id, { text: e.target.value })}
                rows={10}
                placeholder="Put each word or phrase on its own line."
                className="w-full px-2.5 py-2 border-2 border-slate-200 rounded-lg text-sm text-slate-800 focus:outline-hidden focus:border-brand-blue-primary/50"
              />
              <p className="mt-1 text-xs text-slate-500">
                Each line is one choice. Students tap a choice to add it to
                their answer.
              </p>
              <div className="mt-3 flex items-center gap-3">
                <SectionLabel
                  as="span"
                  size="xs"
                  tracking="wider"
                  tone="secondary"
                  space="none"
                >
                  Columns
                </SectionLabel>
                <div
                  role="radiogroup"
                  aria-label="Columns"
                  {...tourFieldAttr(
                    'quiz-stimuli.word-bank-columns',
                    tourType,
                    String(index)
                  )}
                  className="inline-flex rounded-lg border border-slate-300 overflow-hidden"
                >
                  {([1, 2, 3] as const).map((n) => {
                    const on = (s.wordBankColumns ?? 1) === n;
                    return (
                      <button
                        // no-tour-anchor: the group carries quiz-stimuli.word-bank-columns
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() =>
                          updateStimulus(s.id, { wordBankColumns: n })
                        }
                        className={`min-w-[44px] px-3 py-1.5 text-sm font-bold border-l border-slate-300 first:border-l-0 ${on ? 'bg-brand-blue-primary text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : s.type === 'calculator' ? (
            <CalculatorKindControl
              stimulus={s}
              onChange={(updates) => updateStimulus(s.id, updates)}
              anchor={tourFieldAttr(
                'quiz-stimuli.calculator-kind',
                tourType,
                String(index)
              )}
              switchAnchor={tourFieldAttr(
                'quiz-stimuli.calculator-switch',
                tourType,
                String(index)
              )}
            />
          ) : (
            <p className="text-xs text-slate-500 break-all">
              <Link2 className="w-3 h-3 inline mr-1" aria-hidden />
              {s.url}
            </p>
          )}
          {s.type === 'gdoc-embed' && !s.driveFileId && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Share this doc as &ldquo;Anyone with the link can view.&rdquo;
            </p>
          )}
          <StimulusTabFields
            stimulus={s}
            index={index}
            onChange={(updates) => updateStimulus(s.id, updates)}
          />
          {readAloudAvailable && (s.type === 'image' || s.type === 'pdf') && (
            <ReadAloudTextRow
              stimulus={s}
              onChange={(updates) => updateStimulus(s.id, updates)}
            />
          )}
          {isPlayLimitedType(s.type) && (
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                tone="secondary"
                space="xs"
              >
                Play limit (per attempt)
              </SectionLabel>
              <input
                type="number"
                min={0}
                max={20}
                value={s.playLimit ?? ''}
                onChange={(e) => {
                  const raw = parseInt(e.target.value, 10);
                  updateStimulus(s.id, {
                    playLimit:
                      Number.isFinite(raw) && raw > 0
                        ? Math.min(20, raw)
                        : undefined,
                  });
                }}
                placeholder="Unlimited"
                {...tourFieldAttr(
                  'quiz-stimuli.play-limit',
                  tourType,
                  String(index)
                )}
                className={`${inputClass} max-w-[140px]`}
              />
            </div>
          )}
          {attach && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <SectionLabel
                  as="span"
                  size="xs"
                  tracking="wider"
                  tone="secondary"
                  space="none"
                >
                  Shown on
                </SectionLabel>
                {targetCount > 0 && (
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer select-none">
                    <Checkbox
                      size="sm"
                      checked={allAttached}
                      anchor={tourFieldAttr(
                        'quiz-stimuli.attach-all-questions',
                        'quiz',
                        String(index)
                      )}
                      onChange={(checked) =>
                        attach.setStimulusOnAllQuestions(s.id, checked)
                      }
                    />
                    All questions
                  </label>
                )}
              </div>
              {targetCount === 0 ? (
                <p className="text-xs text-slate-500">No questions yet.</p>
              ) : (
                <ul className="space-y-1 max-h-48 overflow-y-auto custom-scrollbar">
                  {questions.map((q, i) => (
                    <li key={q.id}>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none rounded-sm px-1.5 py-1 hover:bg-slate-50">
                        <Checkbox
                          size="sm"
                          checked={q.stimulusIds?.includes(s.id) ?? false}
                          onChange={() =>
                            attach.toggleStimulusOnQuestion(s.id, q.id)
                          }
                          anchor={tourFieldAttr(
                            'quiz-stimuli.attach-question',
                            'quiz',
                            `${index}-${i + 1}`
                          )}
                        />
                        <span className="font-mono font-bold text-slate-500 w-6 shrink-0">
                          Q{i + 1}
                        </span>
                        <span className="truncate">
                          {q.text || (
                            <span className="italic text-slate-500">
                              Untitled question
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                  {bankSlots.map((slot, slotIndex) => (
                    <li key={slot.id}>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none rounded-sm px-1.5 py-1 hover:bg-slate-50">
                        <Checkbox
                          size="sm"
                          checked={slot.stimulusIds?.includes(s.id) ?? false}
                          onChange={() =>
                            attach.toggleStimulusOnSlot(s.id, slot.id)
                          }
                          anchor={tourFieldAttr(
                            'quiz-stimuli.attach-bank-slot',
                            'quiz',
                            `${index}-${slotIndex + 1}`
                          )}
                        />
                        <Shuffle
                          className="w-3.5 h-3.5 text-slate-400 shrink-0"
                          aria-label="Random from bank"
                        />
                        <span className="truncate">
                          {slot.bankTitle} ({slot.count ?? 0} drawn)
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const QuestionStimulusSection: React.FC<{
  state: QuizEditorController;
  questionId: string;
  calculatorAvailable?: boolean;
  wordBankAvailable?: boolean;
  pasteScopeRef?: React.RefObject<HTMLElement | null>;
  metaList?: boolean;
  paperPlacement?: boolean;
}> = ({
  state,
  questionId,
  calculatorAvailable = false,
  wordBankAvailable = false,
  pasteScopeRef,
  metaList = false,
  paperPlacement = false,
}) => {
  const question = state.questions.find((q) => q.id === questionId);
  return (
    <AttachStimulusSection
      state={state}
      attachedIds={question?.stimulusIds}
      calculatorAvailable={calculatorAvailable}
      wordBankAvailable={wordBankAvailable}
      pasteScopeRef={pasteScopeRef}
      metaList={metaList}
      paperPlacement={paperPlacement}
      ownerNoun="question"
      ownerLabel={`Q${state.questions.findIndex((q) => q.id === questionId) + 1}`}
      onToggle={(stimulusId) =>
        state.toggleStimulusOnQuestion(stimulusId, questionId)
      }
    />
  );
};

export const ModifiedStimulusSection: React.FC<{
  state: QuizEditorController;
  questionId: string;
  calculatorAvailable?: boolean;
  wordBankAvailable?: boolean;
  paperPlacement?: boolean;
  level?: 1 | 2;
}> = ({
  state,
  questionId,
  calculatorAvailable = false,
  wordBankAvailable = false,
  paperPlacement = false,
  level = 1,
}) => {
  const question = state.questions.find((q) => q.id === questionId);
  const number = state.questions.findIndex((q) => q.id === questionId) + 1;
  return (
    <AttachStimulusSection
      state={state}
      attachedIds={
        level === 2
          ? question?.modifiedLevel2?.stimulusIds
          : question?.modifiedStimulusIds
      }
      calculatorAvailable={calculatorAvailable}
      wordBankAvailable={wordBankAvailable}
      paperPlacement={paperPlacement}
      ownerNoun="modified version"
      ownerLabel={
        level === 2 ? `Q${number} modified Level 2` : `Q${number} modified`
      }
      emptyValue={level === 2 ? 'Same as Level 1' : 'Same as the question'}
      anchor={tourTypeAttr('quiz-editor.modified-stimuli', 'quiz')}
      onToggle={(stimulusId) =>
        state.toggleStimulusOnQuestion(
          stimulusId,
          questionId,
          level === 2 ? 'level2' : true
        )
      }
    />
  );
};

export const SlotStimulusSection: React.FC<{
  state: QuizEditorController;
  slotId: string;
  calculatorAvailable?: boolean;
  wordBankAvailable?: boolean;
  paperPlacement?: boolean;
}> = ({
  state,
  slotId,
  calculatorAvailable = false,
  wordBankAvailable = false,
  paperPlacement = false,
}) => {
  const slot = state.bankSlots.find((s) => s.id === slotId);
  return (
    <AttachStimulusSection
      state={state}
      attachedIds={slot?.stimulusIds}
      calculatorAvailable={calculatorAvailable}
      wordBankAvailable={wordBankAvailable}
      paperPlacement={paperPlacement}
      ownerNoun="bank"
      ownerLabel={slot?.bankTitle ?? 'bank'}
      onToggle={(stimulusId) => state.toggleStimulusOnSlot(stimulusId, slotId)}
    />
  );
};

const AttachStimulusSection: React.FC<{
  state: QuizEditorController;
  attachedIds: string[] | undefined;
  calculatorAvailable: boolean;
  wordBankAvailable: boolean;
  pasteScopeRef?: React.RefObject<HTMLElement | null>;
  metaList?: boolean;
  paperPlacement?: boolean;
  ownerNoun: 'question' | 'bank' | 'modified version';
  ownerLabel: string;
  emptyValue?: string;
  anchor?: TourAnchorAttrs;
  onToggle: (stimulusId: string) => void;
}> = ({
  state,
  attachedIds,
  calculatorAvailable,
  wordBankAvailable,
  pasteScopeRef,
  metaList = false,
  paperPlacement = false,
  ownerNoun,
  ownerLabel,
  emptyValue = 'None',
  anchor = tourTypeAttr('quiz-stimuli.attach-toggle', 'quiz'),
  onToggle,
}) => {
  const { stimuli, questions, bankSlots } = state;
  const intake = useStimulusIntake(state);
  const { addFromFile } = intake;
  const [pickerSelectedId, setPickerSelectedId] = useState(PICKER_ADD);
  const onPastedFiles = useCallback(
    (files: File[]) =>
      void addFiles(
        addFromFile,
        files.filter((f) => f.type.startsWith('image/')),
        (s) => {
          onToggle(s.id);
          setPickerSelectedId(s.id);
        }
      ),
    [addFromFile, onToggle]
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const onPickerFiles = useCallback(
    (files: File[]) =>
      void addFiles(addFromFile, files, (s) => {
        onToggle(s.id);
        setPickerSelectedId(s.id);
      }),
    [addFromFile, onToggle]
  );
  const footer = React.useContext(PromptFooterContext);
  const fieldId = useId();
  usePasteFiles(
    onPastedFiles,
    intake.busy || !pasteScopeRef,
    pasteScopeRef,
    isImageFile
  );
  const drop = useFilesDrop((files) => {
    void addFiles(addFromFile, files, (s) => {
      onToggle(s.id);
      setPickerSelectedId(s.id);
    });
  }, intake.busy);
  const attachedCount = attachedIds?.length ?? 0;
  const attachedNames = stimuli
    .filter((s) => attachedIds?.includes(s.id))
    .map((s) => stimulusPickerTitle(s, stimuli))
    .join('; ');
  const summary = drop.dragging
    ? 'Drop it here'
    : attachedCount > 0
      ? attachedNames || `${attachedCount} attached`
      : stimuli.length === 0
        ? 'No stimuli yet'
        : 'None attached';

  const onAdded = setPickerSelectedId;
  const addArea = (extraSources?: React.ReactNode) => (
    <>
      <div
        className={`flex flex-col items-center gap-2 rounded-lg border border-dashed px-2.5 py-2.5 ${
          drop.dragging ? 'border-brand-blue-primary' : 'border-slate-300'
        }`}
      >
        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
          {intake.busy ? (
            <Spinner size="xs" />
          ) : (
            <Upload className="h-3.5 w-3.5" aria-hidden />
          )}
          {drop.dragging ? 'Drop it here' : 'Drag a file or paste an image'}
        </span>
        <div className="flex flex-wrap justify-center gap-2">
          <FileSourceButtons
            compact
            intake={intake}
            onAdded={(added) => {
              onToggle(added.id);
              onAdded(added.id);
            }}
          />
          {extraSources}
          {calculatorAvailable && (
            <button
              type="button"
              onClick={() => {
                const added = intake.addCalculator();
                onToggle(added.id);
                onAdded(added.id);
              }}
              disabled={intake.busy}
              {...tourTypeAttr('quiz-stimuli.attach-calculator', 'quiz')}
              className={fileButtonClass}
            >
              <Calculator className="h-3.5 w-3.5" aria-hidden />
              Calculator
            </button>
          )}
        </div>
      </div>
      <UrlAddRow
        busy={intake.busy}
        onAdd={async (url) => {
          const added = await intake.addFromUrl(url);
          if (added) {
            onToggle(added.id);
            onAdded(added.id);
          }
        }}
      />
    </>
  );

  const openPicker = () => {
    setPickerSelectedId(initialPickerSelection(stimuli, attachedIds));
    setPickerOpen(true);
  };
  const usedOn = (stimulusId: string) => [
    ...questionsUsingStimulus(questions, stimulusId).map((i) => `Q${i + 1}`),
    ...questionsUsingModifiedStimulus(questions, stimulusId).map(
      (i) => `Q${i + 1} modified`
    ),
    ...bankSlots
      .filter((slot) => slot.stimulusIds?.includes(stimulusId))
      .map((slot) => slot.bankTitle),
  ];
  const picker = pickerOpen && (
    <StimulusPickerModal
      stimuli={stimuli}
      attachedIds={attachedIds}
      ownerNoun={ownerNoun}
      ownerLabel={ownerLabel}
      usedOn={usedOn}
      onToggle={onToggle}
      selectedId={pickerSelectedId}
      onSelect={setPickerSelectedId}
      addArea={addArea}
      busy={intake.busy}
      onPasteFiles={onPickerFiles}
      onAddText={() => {
        const added = intake.addPassage();
        onToggle(added.id);
        onAdded(added.id);
      }}
      onAddWordBank={
        wordBankAvailable
          ? () => {
              const added = intake.addWordBank();
              onToggle(added.id);
              onAdded(added.id);
            }
          : undefined
      }
      onUpdateStimulus={state.updateStimulus}
      {...(paperPlacement
        ? {
            onPaperPlacement: (id: string, v: QuizStimulusPaperPlacement) =>
              state.updateStimulus(id, { paperPlacement: v }),
            paperUseCount: (id: string) =>
              new Set([
                ...questionsUsingStimulus(questions, id),
                ...questionsUsingModifiedStimulus(questions, id),
              ]).size +
              2 *
                bankSlots.filter((slot) => slot.stimulusIds?.includes(id))
                  .length,
          }
        : {})}
      onClose={() => setPickerOpen(false)}
    />
  );

  if (footer) {
    return (
      <span
        {...drop.dropProps}
        data-testid="question-stimulus-drop-zone"
        className={`rounded-sm ${drop.dragging ? 'bg-brand-blue-lighter' : ''}`}
      >
        <PromptFooterToggle
          icon={FileText}
          label="Stimuli"
          value={drop.dragging || attachedCount > 0 ? summary : emptyValue}
          filled={attachedCount > 0}
          open={pickerOpen}
          hasPopup
          onClick={openPicker}
          anchor={anchor}
        />
        {picker}
      </span>
    );
  }

  if (metaList) {
    return (
      <div
        {...drop.dropProps}
        data-testid="question-stimulus-drop-zone"
        className={`rounded-sm ${drop.dragging ? 'bg-brand-blue-lighter' : ''}`}
      >
        <MetaItem label="Stimuli" htmlFor={fieldId}>
          <button
            id={fieldId}
            type="button"
            onClick={openPicker}
            aria-haspopup="dialog"
            aria-describedby={`${fieldId}-value`}
            {...anchor}
            className={`${metaValueClass} max-w-full py-1`}
          >
            <span
              id={`${fieldId}-value`}
              className={`min-w-0 break-words ${attachedCount > 0 ? '' : 'text-slate-500'}`}
            >
              {summary}
            </span>
            <ChevronRight
              className="h-3.5 w-3.5 shrink-0 text-slate-400"
              aria-hidden
            />
          </button>
        </MetaItem>
        {picker}
      </div>
    );
  }

  return (
    <div
      {...drop.dropProps}
      data-testid="question-stimulus-drop-zone"
      className={`border rounded-lg transition-colors ${
        drop.dragging
          ? 'border-brand-blue-primary bg-brand-blue-lighter'
          : 'border-slate-200 bg-white'
      }`}
    >
      <button
        type="button"
        onClick={openPicker}
        aria-haspopup="dialog"
        {...anchor}
        className="w-full flex items-center gap-2 px-3 py-2 text-left"
      >
        <ChevronRight className="w-4 h-4 text-slate-400" />
        <Paperclip className="w-3.5 h-3.5 text-slate-500" aria-hidden />
        <SectionLabel
          as="span"
          size="xs"
          tracking="wider"
          tone="secondary"
          block={false}
        >
          Stimuli
        </SectionLabel>
        <span className="min-w-0 break-words text-xs text-slate-500 tabular-nums">
          {summary}
        </span>
      </button>
      {picker}
    </div>
  );
};

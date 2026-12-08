// Rubric library + criteria/levels builder in the rubric modal (M12 spec §6.1).

import { copyText } from '@/utils/copyText';
import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  CopyPlus,
  Download,
  Link2,
  Plus,
  Users2,
} from 'lucide-react';
import type { Rubric } from '@/types';
import { useDialog } from '@/context/useDialog';
import {
  suggestDuplicateTitle,
  useLibraryDuplicate,
} from '@/components/common/library';
import { useRubrics, type UseRubricsResult } from '@/hooks/useRubrics';
import { rubricToCsv } from '@/utils/rubricCsv';
import { rubricTotalPoints, withFittedScale } from '@/utils/rubricPoints';
import { useRubricLevelOrder } from '@/hooks/useRubricLevelOrder';
import { RubricTableModal } from './RubricTableModal';
import type { OverflowMenuItem } from '@/components/common/OverflowMenu';
import type { RubricFromSend } from '@/utils/import/rubricFromSend';
import { isScoringGuide } from '@/utils/rubricGuide';
import { validateRubric } from '@/utils/rubricValidate';
import { blankRubric } from '@/utils/rubricBlank';
import { tourTypeAttr } from '@/config/tourAnchors';
import {
  FIXTURE_RUBRIC_AI,
  useRubricAiImport,
} from '@/hooks/useRubricAiImport';
import { RubricImportWizard } from '@/components/import/RubricImportWizard';
import { librarySharePath } from '@/utils/shareRoutes';
import { useRubricPlcShare } from '@/hooks/useRubricPlcShare';

export interface RubricBuilderPanelProps {
  questionId: string;
  existingSnapshot?: Rubric;
  /** A promise keeps Attach busy until it settles; a rejection shows its message. */
  onAttach: (rubric: Rubric, rubricId?: string) => void | Promise<void>;
  onDetach: () => void;
  onClose: () => void;
  teacherUid: string;
  attachLabel?: string;
  /** Attaching needs this total, so a modified rubric scores out of the same points. */
  requiredTotal?: number;
  /** Attaching scores the rubric out of these points, the question's worth on an assigned quiz. */
  fitTotal?: number;
  /** Replaces the live library, for the dev page. */
  source?: UseRubricsResult;
}

// Order-stable projection of the meaningful fields, used to detect unsaved
// edits without false-positiving on key insertion order.
const rubricSignature = (r: Rubric): string =>
  JSON.stringify([
    r.title.trim(),
    r.description?.trim() ?? '',
    r.totalPoints ?? null,
    r.scale ?? null,
    r.criteria.map((c) => [
      c.name.trim(),
      c.description?.trim() ?? '',
      c.levels.map((l) => [
        l.label.trim(),
        l.points,
        l.description?.trim() ?? '',
      ]),
      c.guide ? (c.guide.examples ?? []).map((e) => e.trim()) : null,
    ]),
  ]);

const stamped = (r: Rubric): Rubric => ({
  ...withFittedScale(r),
  updatedAt: Date.now(),
});

export const RubricBuilderPanel: React.FC<RubricBuilderPanelProps> = ({
  existingSnapshot,
  onAttach,
  onDetach,
  onClose,
  teacherUid,
  attachLabel = 'Attach to question',
  requiredTotal,
  fitTotal,
  source,
}) => {
  const live = useRubrics(source ? undefined : teacherUid);
  const { rubrics, saveRubric, shareRubric } = source ?? live;
  const { showConfirm } = useDialog();
  const [duplicateStatus, setDuplicateStatus] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);
  const rubricDuplicate = useLibraryDuplicate<Rubric>({
    duplicate: async (rubric) => {
      const now = Date.now();
      const copy: Rubric = {
        ...rubric,
        id: crypto.randomUUID(),
        title: suggestDuplicateTitle(rubric.title || 'Untitled rubric'),
        createdAt: now,
        updatedAt: now,
      };
      await saveRubric(copy);
      return copy;
    },
    addToast: (message, tone) =>
      setDuplicateStatus({
        message,
        tone: tone === 'success' ? 'success' : 'error',
      }),
    errorMessage: 'That rubric could not be duplicated.',
  });
  const [draft, setDraft] = useState<Rubric>(
    () => existingSnapshot ?? blankRubric()
  );
  // Signature of the last rubric loaded into the draft (open, library pick, or
  // save), so destructive loads can tell edited drafts from untouched ones.
  const loadedSignatureRef = useRef<string | null>(null);
  loadedSignatureRef.current ??= rubricSignature(draft);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const plcShare = useRubricPlcShare({
    enabled: !source,
    onStatus: (message, tone) => setDuplicateStatus({ message, tone }),
  });
  const [importOpen, setImportOpen] = useState(false);
  const liveAi = useRubricAiImport();
  const rubricAi = source ? FIXTURE_RUBRIC_AI : liveAi;
  // Remounts the rubric modal when a library pick or CSV replaces the draft.
  const [loadCount, setLoadCount] = useState(0);
  const [levelOrder, switchLevelOrder] = useRubricLevelOrder();

  const errors = useMemo(() => validateRubric(draft), [draft]);
  const guide = isScoringGuide(draft);

  const maxSum = rubricTotalPoints(draft);
  const totalMismatch = requiredTotal !== undefined && maxSum !== requiredTotal;
  const refits = fitTotal !== undefined && maxSum !== fitTotal;
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);

  // Risk 2: attached snapshot older than the library copy it came from.
  const libraryCopy = rubrics.find((r) => r.id === existingSnapshot?.id);
  const isStale =
    !!existingSnapshot &&
    !!libraryCopy &&
    libraryCopy.updatedAt > existingSnapshot.updatedAt;

  const handleExport = () => {
    const csv = rubricToCsv(draft);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.title.trim() || 'rubric'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToLibrary = async () => {
    setSaveError(null);
    try {
      await saveRubric(stamped(draft));
      loadedSignatureRef.current = rubricSignature(draft);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Failed to save rubric.'
      );
    }
  };

  const savedInLibrary = rubrics.find((r) => r.id === draft.id);

  const handleAttach = async () => {
    if (errors.length > 0 || totalMismatch || attaching) return;
    // A new rubric joins the library so other widgets can reuse it; saving first keeps the snapshot from reading as stale.
    if (!savedInLibrary) {
      saveRubric({ ...withFittedScale(draft), updatedAt: Date.now() }).catch(
        (err: unknown) =>
          console.error('[RubricBuilderPanel] library save failed:', err)
      );
    }
    const attached: Rubric = {
      ...withFittedScale(draft),
      ...(refits ? { totalPoints: fitTotal } : {}),
      updatedAt: Date.now(),
    };
    setAttachError(null);
    setAttaching(true);
    try {
      await onAttach(attached, attached.id);
    } catch (err) {
      setAttachError(
        err instanceof Error
          ? err.message
          : "Couldn't attach this rubric. Try again."
      );
    } finally {
      setAttaching(false);
    }
  };
  // Sharing copies the saved library doc, so a draft that has diverged from it
  // would silently share the stale version.
  const draftDivergedFromLibrary =
    !!savedInLibrary &&
    rubricSignature(draft) !== rubricSignature(savedInLibrary);
  const canShare = !!savedInLibrary && !draftDivergedFromLibrary;
  const shareBlockedReason = canShare
    ? null
    : 'Save to library before sharing or copying.';

  const handleShare = async () => {
    if (!savedInLibrary || draftDivergedFromLibrary) return;
    setSharing(true);
    setShareError(null);
    setShareUrl(null);
    setCopied(false);
    try {
      const shareId = await shareRubric(savedInLibrary.id);
      const url = `${window.location.origin}${librarySharePath('rubric', shareId)}`;
      setShareUrl(url);
      // A refused copy still leaves the link shown below for manual copy.
      if (await copyText(url)) setCopied(true);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Share failed.');
    } finally {
      setSharing(false);
    }
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    if (await copyText(shareUrl)) setCopied(true);
    else setShareError('Could not copy — select and copy the link manually.');
  };

  const loadRubric = (pickedId: string | null) =>
    loadIntoDraft(rubrics.find((r) => r.id === pickedId) ?? null);
  const draftEdited = () =>
    rubricSignature(draft) !== loadedSignatureRef.current;
  const confirmDiscard = () =>
    showConfirm(
      'Loading another rubric replaces the criteria and levels you have edited here. Save to library first if you want to keep them.',
      {
        title: 'Discard unsaved rubric edits?',
        variant: 'warning',
        confirmLabel: 'Discard and Load',
      }
    );
  const loadIntoDraft = async (picked: Rubric | null, confirmed = false) => {
    if (!confirmed && draftEdited() && !(await confirmDiscard())) return false;
    const next = picked ? { ...picked } : blankRubric();
    loadedSignatureRef.current = rubricSignature(next);
    setDraft(next);
    setLoadCount((n) => n + 1);
    setImportWarnings([]);
    setShareUrl(null);
    setShareError(null);
    setCopied(false);
    return true;
  };
  // An imported rubric opens here unsaved; Save to library or Attach keeps it.
  const loadImported = async (read: RubricFromSend) => {
    // The discard question was asked before Import opened, so a paid AI read is never thrown away.
    const loaded = await loadIntoDraft(
      { ...blankRubric(), ...read.rubric },
      true
    );
    if (loaded) {
      // The new draft has unsaved changes compared to the library.
      loadedSignatureRef.current = 'imported';
      setImportWarnings(read.warnings);
    }
  };
  const picker: OverflowMenuItem[] = [
    {
      id: 'new',
      label: 'New rubric',
      icon: Plus,
      onClick: () => void loadRubric(null),
    },
    ...rubrics.map((r) => ({
      id: r.id,
      label: r.title || 'Untitled rubric',
      checked: r.id === draft.id,
      onClick: () => void loadRubric(r.id),
    })),
  ];
  const shareOrExplain = (run: () => void) => () => {
    if (canShare) run();
    else setShareError(shareBlockedReason);
  };
  const share: OverflowMenuItem[] = [
    ...(guide
      ? []
      : [
          {
            id: 'csv-export',
            label: 'Export CSV',
            icon: Download,
            onClick: handleExport,
            anchor: tourTypeAttr('quiz-rubric.csv-export', 'quiz'),
          },
        ]),
    {
      id: 'share',
      label: 'Get link',
      icon: Link2,
      loading: sharing,
      disabled: sharing,
      onClick: shareOrExplain(() => void handleShare()),
      anchor: tourTypeAttr('quiz-rubric.share', 'quiz'),
    },
    ...(plcShare.canShare || source
      ? [
          {
            id: 'share-with-plc',
            label: 'Share with PLC',
            icon: Users2,
            onClick: shareOrExplain(() => {
              if (savedInLibrary) plcShare.share(savedInLibrary);
            }),
            anchor: tourTypeAttr('quiz-rubric.share-plc', 'quiz'),
          },
        ]
      : []),
  ];
  const settings: OverflowMenuItem[] = [
    {
      id: 'duplicate',
      label: 'Make a copy',
      icon: CopyPlus,
      onClick: shareOrExplain(() => {
        if (!savedInLibrary) return;
        setDuplicateStatus(null);
        void rubricDuplicate.duplicate(savedInLibrary);
      }),
      anchor: tourTypeAttr('quiz-rubric.duplicate', 'quiz'),
    },
  ];
  const messages = (
    <>
      {duplicateStatus && (
        <p
          className={`text-xs ${duplicateStatus.tone === 'success' ? 'text-emerald-700' : 'text-rose-700'}`}
          role={duplicateStatus.tone === 'success' ? 'status' : 'alert'}
        >
          {duplicateStatus.message}
        </p>
      )}
      {shareError && (
        <p className="text-xs text-rose-700" role="alert">
          {shareError}
        </p>
      )}
      {shareUrl && (
        <div className="flex items-center gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
          <input
            type="text"
            readOnly
            value={shareUrl}
            aria-label="Rubric share link"
            {...tourTypeAttr('quiz-rubric.share-link', 'quiz')}
            className="flex-1 bg-transparent text-xs text-slate-700 focus:outline-hidden"
            onFocus={(e) => e.target.select()}
          />
          <button
            onClick={() => void handleCopyShareUrl()}
            aria-label="Copy rubric share link"
            {...tourTypeAttr('quiz-rubric.share-copy', 'quiz')}
            className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-sm transition-colors focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40"
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-600" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </button>
        </div>
      )}

      {importWarnings.length > 0 && (
        <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-xs space-y-1">
          {importWarnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}

      {errors.length > 0 && (
        <div
          role="alert"
          className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs space-y-1"
        >
          {errors.map((e, i) => (
            <p key={i}>{e}</p>
          ))}
        </div>
      )}
      {saveError && (
        <p className="text-xs text-rose-700" role="alert">
          {saveError}
        </p>
      )}
    </>
  );
  return (
    <>
      {plcShare.modal}
      {/* Outside the Escape-stopping wrapper so Escape still closes the wizard. */}
      <RubricImportWizard
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        ai={rubricAi}
        onRead={(read) => void loadImported(read)}
      />
      {/* Keeps Escape in the rubric modal from also closing the host editor. */}
      <div onKeyDown={(e) => e.stopPropagation()}>
        <RubricTableModal
          rubric={draft}
          order={levelOrder}
          onOrderChange={switchLevelOrder}
          scores={new Map()}
          onClose={onClose}
          editStructure
          controlled={{
            draft,
            setDraft,
            picker,
            loadKey: loadCount,
            onImport: () =>
              void (async () => {
                if (draftEdited() && !(await confirmDiscard())) return;
                setImportOpen(true);
              })(),
            share,
            settings,
            toolbar: isStale ? (
              <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-amber-800">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
                Library copy changed. Re-attach to update.
              </p>
            ) : undefined,
            belowTable: <div className="mt-4 space-y-2">{messages}</div>,
            footer: (
              <div className="flex flex-col items-center gap-2">
                {totalMismatch && (
                  <p className="text-sm font-bold text-rose-700" role="alert">
                    {`Total must be ${requiredTotal} points to match the main rubric.`}
                  </p>
                )}
                {refits && (
                  <p className="text-sm font-semibold text-slate-700">
                    {`This question is worth ${fitTotal} ${fitTotal === 1 ? 'point' : 'points'}. The rubric will be scored out of ${fitTotal}.`}
                  </p>
                )}
                {attachError && (
                  <p className="text-sm font-bold text-rose-700" role="alert">
                    {attachError}
                  </p>
                )}
                <div className="flex flex-wrap justify-center gap-3">
                  {existingSnapshot && (
                    <button
                      type="button"
                      onClick={onDetach}
                      {...tourTypeAttr('quiz-rubric.detach', 'quiz')}
                      className="rounded-lg px-4 py-2.5 text-sm font-bold text-rose-700 transition-colors hover:bg-rose-50"
                    >
                      Detach rubric
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSaveToLibrary()}
                    disabled={errors.length > 0}
                    {...tourTypeAttr('quiz-rubric.save-library', 'quiz')}
                    className="rounded-lg border border-slate-300 bg-white px-6 py-2.5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                  >
                    Save to library
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAttach()}
                    disabled={errors.length > 0 || totalMismatch || attaching}
                    {...tourTypeAttr('quiz-rubric.attach', 'quiz')}
                    className="rounded-lg bg-brand-blue-primary px-8 py-2.5 text-sm font-bold text-white transition-colors hover:bg-brand-blue-dark disabled:opacity-50"
                  >
                    {attachLabel}
                  </button>
                </div>
              </div>
            ),
          }}
        />
      </div>
    </>
  );
};

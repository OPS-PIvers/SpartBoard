import React, { useEffect, useId, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { CollapsibleSection } from '@/components/common/library/CollapsibleSection';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { useActivityWallLibrary } from '@/hooks/useActivityWallLibrary';
import { classLinkService } from '@/utils/classlinkService';
import {
  buildDefaultWall,
  normalizeActivityWallLibraryEntry,
} from '@/utils/activityWallNormalize';
import { resolveActivityWallBuildingDefaults } from '../buildingDefaults';
import type {
  ActivityWallLayout,
  ActivityWallLibraryEntry,
  ClassLinkClass,
} from '@/types';
import { LayoutPicker } from './LayoutPicker';
import { LAYOUT_OPTIONS } from './layoutOptions';
import { SectionsEditor } from './SectionsEditor';
import { cleanTimePeriods, timePeriodError } from './timePeriods';
import type { WallStructure } from './constants';
import { AppearancePicker } from './AppearancePicker';
import { PostTypesToggles } from './PostTypesToggles';
import { ModerationAndAccess } from './ModerationAndAccess';
import { LimitsAndEditing } from './LimitsAndEditing';
import { EngagementSettings } from './EngagementSettings';
import { tourAttr, tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';

import { TextLinkButton } from '@/components/common/TextLinkButton';
interface WallEditorModalProps {
  open: boolean;
  entry: ActivityWallLibraryEntry | null;
  widgetId: string;
  widgetType: string;
  onClose: () => void;
  onSaved: (entry: ActivityWallLibraryEntry) => void;
  /** Saves somewhere other than the signed-in teacher's own library (a colleague's wall). */
  save?: (entry: ActivityWallLibraryEntry) => Promise<void>;
  /** On a colleague's wall: classes this teacher can't change, and whether they may add classes. */
  classLock?: { locked: string[]; canAdd: boolean };
  /** Folder a new wall is filed in. */
  newFolderId?: string | null;
  /** Renders as a full page with a back arrow (the Library page) instead of a modal. */
  asPage?: { backLabel: string };
}

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';

const CHANGE_LAYOUT_WARNING =
  'Changing the layout keeps every existing post and the fields it was submitted with. Posts may land in a default spot until you move them.';

/** Deprecated legacy fields are still written so the deployed client keeps working. */
const legacyFieldsFor = (
  draft: ActivityWallLibraryEntry
): Pick<ActivityWallLibraryEntry, 'mode' | 'identificationMode'> => ({
  mode: draft.layout === 'wordcloud' ? 'text' : 'photo',
  identificationMode: draft.showNames ? 'name' : 'anonymous',
});

const layoutLabel = (layout: ActivityWallLayout): string =>
  LAYOUT_OPTIONS.find((option) => option.layout === layout)?.label ?? layout;

/** Two-step wall editor: layout card grid, then one scrollable grouped form. */
export const WallEditorModal: React.FC<WallEditorModalProps> = ({
  open,
  entry,
  widgetId,
  widgetType,
  onClose,
  onSaved,
  save,
  classLock,
  newFolderId,
  asPage,
}) => {
  const { user, featurePermissions, selectedBuildings, canAccessFeature } =
    useAuth();
  // Assign owns a teacher's own wall's classes once it is on.
  const assignOwnsClasses = canAccessFeature('activity-wall-assign');
  const { saveActivity } = useActivityWallLibrary(user?.uid);
  const titleId = useId();
  const promptId = useId();

  const buildingDefaults = useMemo(
    () =>
      resolveActivityWallBuildingDefaults(
        featurePermissions,
        selectedBuildings
      ),
    [featurePermissions, selectedBuildings]
  );

  const makeDraft = (): ActivityWallLibraryEntry => {
    if (entry) {
      const normalized = normalizeActivityWallLibraryEntry(entry.id, entry);
      // Legacy walls only stored a single classId; seed classIds so saving doesn't strip the class gate.
      if (!normalized.classIds?.length && normalized.classId) {
        normalized.classIds = [normalized.classId];
      }
      return normalized;
    }
    const blank = buildDefaultWall(buildingDefaults);
    return {
      ...blank,
      layout: buildingDefaults.layout ?? blank.layout,
      allowGuests: buildingDefaults.allowGuests ?? blank.allowGuests,
      showNames: buildingDefaults.showNames ?? blank.showNames,
      maxPostsPerStudent:
        buildingDefaults.maxPostsPerStudent ?? blank.maxPostsPerStudent,
      ...(newFolderId ? { folderId: newFolderId } : {}),
    };
  };

  const sessionKey = `${open ? 'open' : 'closed'}:${entry?.id ?? 'new'}`;
  const [prevKey, setPrevKey] = useState(sessionKey);
  const [draft, setDraft] = useState<ActivityWallLibraryEntry>(makeDraft);
  const [step, setStep] = useState<1 | 2>(entry ? 2 : 1);
  const [showLayoutWarning, setShowLayoutWarning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [baseline, setBaseline] = useState(() => JSON.stringify(draft));
  const { showConfirm } = useDialog();
  const isDirty = JSON.stringify(draft) !== baseline;
  const requestClose = () => {
    if (!isDirty || saving) {
      onClose();
      return;
    }
    void showConfirm('Discard your unsaved changes to this wall?', {
      title: 'Discard changes',
      variant: 'warning',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
    }).then((ok) => {
      if (ok) onClose();
    });
  };

  if (prevKey !== sessionKey) {
    setPrevKey(sessionKey);
    const fresh = makeDraft();
    setDraft(fresh);
    setBaseline(JSON.stringify(fresh));
    setStep(entry ? 2 : 1);
    setShowLayoutWarning(false);
    setError(null);
    setSaving(false);
  }

  const [classes, setClasses] = useState<ClassLinkClass[]>([]);
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    void (async () => {
      try {
        const data = await classLinkService.getRosters();
        if (!cancelled) setClasses(data.classes);
      } catch (err) {
        if (import.meta.env.DEV) {
          console.warn('[WallEditorModal] ClassLink fetch failed:', err);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const patch = (updates: Partial<ActivityWallLibraryEntry>) =>
    setDraft((prev) => ({ ...prev, ...updates }));

  const layout = draft.layout ?? 'wall';
  const isWordCloud = layout === 'wordcloud';

  /** Seeds placeholder columns/rows so a brand-new wall isn't saved empty. */
  const seedForLayout = (
    next: ActivityWallLayout,
    current: ActivityWallLibraryEntry
  ): Partial<ActivityWallLibraryEntry> => {
    if (entry) return {};
    if (next === 'columns' && !current.sections?.length) {
      return {
        sections: [
          { id: crypto.randomUUID(), label: 'Column 1' },
          { id: crypto.randomUUID(), label: 'Column 2' },
        ],
      };
    }
    if (
      next === 'table' &&
      !current.tableRows?.length &&
      !current.tableCols?.length
    ) {
      return {
        tableRows: [
          { id: crypto.randomUUID(), label: 'Row 1' },
          { id: crypto.randomUUID(), label: 'Row 2' },
        ],
        tableCols: [
          { id: crypto.randomUUID(), label: 'Column 1' },
          { id: crypto.randomUUID(), label: 'Column 2' },
        ],
      };
    }
    return {};
  };

  const chooseLayout = (next: ActivityWallLayout) => {
    patch({ layout: next, ...seedForLayout(next, draft) });
    setStep(2);
    setShowLayoutWarning(false);
  };

  const handleSave = async () => {
    const title = draft.title.trim();
    if (!title) {
      setError('Give the wall a title.');
      return;
    }
    const prompt = draft.prompt.trim();
    if (!prompt) {
      setError('Add a prompt for students.');
      return;
    }
    const trimSections = (items: { id: string; label: string }[] | undefined) =>
      (items ?? [])
        .map((item) => ({ ...item, label: item.label.trim() }))
        .filter((item) => item.label.length > 0);

    const trimmedSections = trimSections(draft.sections);
    const trimmedRows = trimSections(draft.tableRows);
    const trimmedCols = trimSections(draft.tableCols);

    if (draft.layout === 'columns' && trimmedSections.length === 0) {
      setError('Add at least one column before saving.');
      return;
    }
    if (
      draft.layout === 'table' &&
      (trimmedRows.length === 0 || trimmedCols.length === 0)
    ) {
      setError('Add at least one row and one column before saving.');
      return;
    }

    const timelineDates = draft.layout === 'timeline';
    const timePeriods = cleanTimePeriods(draft.timePeriods);
    const periodError = timelineDates
      ? timePeriods.map(timePeriodError).find(Boolean)
      : null;
    if (periodError) {
      setError(`Time periods: ${periodError}`);
      return;
    }

    const now = Date.now();
    const next: ActivityWallLibraryEntry = {
      ...draft,
      ...legacyFieldsFor(draft),
      title,
      prompt,
      sections: trimmedSections,
      tableRows: trimmedRows,
      tableCols: trimmedCols,
      ...(timelineDates
        ? { timePeriods, timelineGroups: trimSections(draft.timelineGroups) }
        : {}),
      createdAt: draft.createdAt || now,
      updatedAt: now,
    };
    // Firestore rejects `undefined`; mirror classIds[0] onto the deprecated
    // single-class field only when a class is targeted.
    const primaryClassId = next.classIds?.[0];
    if (primaryClassId) next.classId = primaryClassId;
    else delete next.classId;

    setSaving(true);
    setError(null);
    try {
      await (save ?? saveActivity)(next);
      onSaved(next);
      onClose();
    } catch (err) {
      console.error('[WallEditorModal] save failed:', err);
      setError('Could not save this wall. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const structure: WallStructure = {
    sections: draft.sections,
    tableRows: draft.tableRows,
    tableCols: draft.tableCols,
    mapCenter: draft.mapCenter,
    timePeriods: draft.timePeriods,
    timelineGroups: draft.timelineGroups,
  };

  const title = entry ? 'Edit wall' : 'New wall';
  const footer =
    step === 2 ? (
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-red-600" role="alert">
          {error ?? ''}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={requestClose}
            {...tourAttr('activity-wall-editor.cancel', widgetId, widgetType)}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            {...tourAttr('activity-wall-editor.save', widgetId, widgetType)}
            className="rounded-xl bg-brand-blue-primary px-4 py-2 text-sm font-bold text-white transition hover:bg-brand-blue-dark disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save wall'}
          </button>
        </div>
      </div>
    ) : (
      <div className="flex justify-end">
        <button
          type="button"
          onClick={requestClose}
          {...tourAttr('activity-wall-editor.cancel', widgetId, widgetType)}
          className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          Cancel
        </button>
      </div>
    );
  const body = (
    <>
      {showLayoutWarning && (
        <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {CHANGE_LAYOUT_WARNING}
        </p>
      )}
      {step === 1 ? (
        <div className="pb-2">
          <LayoutPicker
            value={draft.layout ?? null}
            onSelect={chooseLayout}
            widgetId={widgetId}
            widgetType={widgetType}
          />
        </div>
      ) : (
        <div className="space-y-4 pb-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="text-sm font-semibold text-slate-700">
              {`Layout: ${layoutLabel(layout)}`}
            </span>
            <TextLinkButton
              onClick={() => {
                if (entry) setShowLayoutWarning(true);
                setStep(1);
              }}
              anchor={tourAttr(
                'activity-wall-editor.change-layout',
                widgetId,
                widgetType
              )}
              tone="brand"
              size="sm"
              underline
            >
              Change layout
            </TextLinkButton>
          </div>

          <div>
            <label
              className="mb-1 block text-sm font-bold text-slate-700"
              htmlFor={titleId}
            >
              Title
            </label>
            <input
              id={titleId}
              {...tourTypeAttr('editor.title', 'activity-wall')}
              className={inputClass}
              value={draft.title}
              onChange={(event) => patch({ title: event.target.value })}
            />
          </div>

          <div>
            <label
              className="mb-1 block text-sm font-bold text-slate-700"
              htmlFor={promptId}
            >
              Prompt
            </label>
            <textarea
              id={promptId}
              {...tourAttr('activity-wall-editor.prompt', widgetId, widgetType)}
              rows={3}
              className={inputClass}
              value={draft.prompt}
              onChange={(event) => patch({ prompt: event.target.value })}
            />
          </div>

          <SectionsEditor
            layout={layout}
            value={structure}
            onChange={(next) => patch(next)}
          />

          {!isWordCloud && (
            <CollapsibleSection
              label="Submission types"
              defaultOpen
              anchor={tourFieldAttr(
                'activity-wall-editor.section',
                'activity-wall',
                'submission-types'
              )}
            >
              <PostTypesToggles
                value={
                  draft.allowedTypes ?? {
                    photo: false,
                    link: false,
                    file: false,
                    video: false,
                  }
                }
                onChange={(allowedTypes) => patch({ allowedTypes })}
                widgetId={widgetId}
                widgetType={widgetType}
              />
            </CollapsibleSection>
          )}

          <CollapsibleSection
            label="Appearance"
            anchor={tourFieldAttr(
              'activity-wall-editor.section',
              'activity-wall',
              'appearance'
            )}
          >
            <AppearancePicker
              value={
                draft.appearance ?? {
                  kind: 'gradient',
                  value: 'bg-gradient-to-br from-slate-900 to-slate-700',
                }
              }
              onChange={(appearance) => patch({ appearance })}
              widgetId={widgetId}
              widgetType={widgetType}
            />
          </CollapsibleSection>

          <CollapsibleSection
            label="Moderation & access"
            anchor={tourFieldAttr(
              'activity-wall-editor.section',
              'activity-wall',
              'moderation'
            )}
          >
            <ModerationAndAccess
              moderationEnabled={draft.moderationEnabled}
              allowGuests={draft.allowGuests ?? false}
              showNames={draft.showNames ?? false}
              studentsCanSeePosts={draft.studentsCanSeePosts ?? true}
              classIds={draft.classIds ?? []}
              classLock={classLock}
              classes={assignOwnsClasses && !classLock ? [] : classes}
              widgetId={widgetId}
              widgetType={widgetType}
              onChange={(next) => patch(next)}
            />
          </CollapsibleSection>

          <CollapsibleSection
            label="Engagement"
            anchor={tourFieldAttr(
              'activity-wall-editor.section',
              'activity-wall',
              'engagement'
            )}
          >
            <EngagementSettings
              allowLikes={draft.allowLikes ?? false}
              allowComments={draft.allowComments ?? false}
              allowCommentResponses={draft.allowCommentResponses ?? false}
              widgetId={widgetId}
              widgetType={widgetType}
              onChange={(next) => patch(next)}
            />
          </CollapsibleSection>

          <CollapsibleSection
            label="Limits & editing"
            anchor={tourFieldAttr(
              'activity-wall-editor.section',
              'activity-wall',
              'limits'
            )}
          >
            <LimitsAndEditing
              maxPostsPerStudent={draft.maxPostsPerStudent ?? 0}
              allowStudentEdit={draft.allowStudentEdit ?? false}
              allowStudentDelete={draft.allowStudentDelete ?? false}
              widgetId={widgetId}
              widgetType={widgetType}
              onChange={(next) => patch(next)}
            />
          </CollapsibleSection>
        </div>
      )}
    </>
  );

  if (asPage) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-white">
        <div className="flex shrink-0 items-center gap-3 bg-brand-blue-primary px-4 py-3.5 text-white md:px-6">
          <button
            type="button"
            onClick={requestClose}
            {...tourAttr('activity-wall-editor.back', widgetId, widgetType)}
            aria-label={asPage.backLabel}
            title={asPage.backLabel}
            className="relative touch-target-expand -ml-1.5 shrink-0 rounded-lg p-1.5 text-white hover:bg-white/20"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-lg font-black leading-snug">
            {title}
          </h2>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-4 md:px-6">
          <div className="mx-auto max-w-2xl">{body}</div>
        </div>
        <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-4 md:px-6">
          <div className="mx-auto max-w-2xl">{footer}</div>
        </div>
      </div>
    );
  }

  return (
    <Modal
      accent={LIBRARY_HEADER_ACCENTS['activity-wall']}
      isOpen
      onClose={requestClose}
      title={title}
      maxWidth="max-w-2xl"
      contentClassName="px-6 scrollbar-gutter-stable"
      footer={footer}
    >
      {body}
    </Modal>
  );
};

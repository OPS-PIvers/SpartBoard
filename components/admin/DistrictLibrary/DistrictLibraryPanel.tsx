import { PageSkeleton } from '@/components/common/PageSkeleton';
import { Button } from '@/components/common/Button';
import React, { useMemo, useRef, useState } from 'react';
import { Library, Upload } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { tourAttr } from '@/config/tourAnchors';
import {
  deleteDistrictLibraryItem,
  publishDistrictPackage,
  setDistrictLibraryStatus,
  previewPackageChanges,
  useDistrictLibraryItems,
  type PublishProgress,
  type QuestionChanges,
} from '@/hooks/useDistrictLibraryAdmin';
import {
  readDistrictPackage,
  type ReadDistrictPackage,
} from '@/utils/districtLibraryPackageReader';
import {
  checkPackageUpload,
  planPackageUpload,
  type UploadProblem,
} from '@/utils/districtLibraryPublish';
import { packageForMyDistrict } from '@/utils/districtLibraryDistrict';
import { isOtherDistrictAdmin, isSiteAdminActor } from '@/utils/superAdmin';
import { targetsNobody } from '@/utils/districtLibraryTargeting';
import { canonicalBuildingId } from '@/config/buildings';
import type { DistrictLibraryItem } from '@/types/districtLibrary';
import {
  DistrictLibraryFolderView,
  type AdminPlace,
} from './DistrictLibraryFolderView';
import {
  moveDistrictItems,
  useDistrictFolderAudiences,
  useDistrictFolders,
} from '@/hooks/useDistrictLibraryFolders';
import { childFolders, folderChain } from '@/utils/districtLibraryFolders';
import { Select } from '@/components/common/Select';
import { Spinner } from '@/components/common/Spinner';
import { formatMonthDayYear } from '@/utils/formatDates';

interface PendingUpload {
  fileName: string;
  pkg: ReadDistrictPackage;
  onlyId?: string;
  changes: QuestionChanges;
}

export const DistrictLibraryPanel: React.FC = () => {
  const { user, isAdmin, adminDoc, roleId, orgId } = useAuth();
  const { showConfirm } = useDialog();
  const buildings = useAdminBuildings();
  const libraryAdmin =
    isSiteAdminActor(isAdmin, adminDoc) ||
    isOtherDistrictAdmin(isAdmin, roleId, orgId);
  const { items, loading, error } = useDistrictLibraryItems(libraryAdmin);
  const folders = useDistrictFolders(libraryAdmin);
  const audiences = useDistrictFolderAudiences(libraryAdmin);
  const [place, setPlace] = useState<AdminPlace>('all');
  const [uploadFolder, setUploadFolder] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string | null>(null);
  const [pending, setPending] = useState<PendingUpload | null>(null);
  const [problems, setProblems] = useState<string[] | null>(null);
  const [progress, setProgress] = useState<PublishProgress | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failed, setFailed] = useState<UploadProblem[]>([]);
  const unmovedIds = useRef<string[]>([]);

  const byId = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );
  const buildingName = (id: string): string =>
    buildings.find((b) => b.id === canonicalBuildingId(id))?.name ?? id;

  const pickFile = (onlyId?: string) => {
    replaceTarget.current = onlyId ?? null;
    unmovedIds.current = [];
    setMessage(null);
    setProblems(null);
    setFailed([]);
    fileInput.current?.click();
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const onlyId = replaceTarget.current ?? undefined;
    const result = await readDistrictPackage(file);
    if (!result.ok) {
      setProblems(result.errors);
      return;
    }
    const pkg = await packageForMyDistrict(result.pkg);
    if (onlyId && !pkg.contents.manifest.entries.some((e) => e.id === onlyId)) {
      setProblems([
        `This package does not contain "${byId.get(onlyId)?.title ?? onlyId}".`,
      ]);
      return;
    }
    try {
      const changes = await previewPackageChanges(pkg, byId);
      setPending({ fileName: file.name, pkg, onlyId, changes });
      setUploadFolder(place !== 'all' && place !== 'drafts' ? place : null);
    } catch (err) {
      setProblems([
        err instanceof Error
          ? err.message
          : 'Could not compare with the library.',
      ]);
    }
  };

  const runUpload = async () => {
    if (!pending || !user) return;
    setActionError(null);
    const removedCount = plan.reduce(
      (n, p) => n + (pending.changes[p.entry.id]?.removed.length ?? 0),
      0
    );
    if (removedCount > 0) {
      const ok = await showConfirm(
        `This removes ${removedCount} ${removedCount === 1 ? 'question' : 'questions'} from teachers' copies. Open assignments keep them unless a teacher syncs the assignment to the latest version. Continue?`,
        {
          title: 'Remove questions',
          confirmLabel: 'Continue',
          variant: 'warning',
        }
      );
      if (!ok) return;
    }
    try {
      const result = await publishDistrictPackage(pending.pkg, user.uid, {
        onlyIds: pending.onlyId ? new Set([pending.onlyId]) : undefined,
        onProgress: setProgress,
      });
      const parts = [
        result.added.length > 0 ? `${result.added.length} added as drafts` : '',
        result.updated.length > 0 ? `${result.updated.length} updated` : '',
      ].filter(Boolean);
      setMessage(parts.length > 0 ? `${parts.join(', ')}.` : null);
      setFailed(result.failed);
      if (uploadFolder) {
        unmovedIds.current = [
          ...new Set([...unmovedIds.current, ...result.addedIds]),
        ];
        if (unmovedIds.current.length > 0) {
          await moveDistrictItems(unmovedIds.current, uploadFolder, {
            folders,
            audiences,
            items,
            uid: user.uid,
          });
          unmovedIds.current = [];
        }
      }
      if (result.failed.length === 0) setPending(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setProgress(null);
    }
  };

  const withBusy = async (id: string, action: () => Promise<void>) => {
    setBusyId(id);
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusyId(null);
    }
  };

  const togglePublished = async (item: DistrictLibraryItem) => {
    if (!user) return;
    if (item.status === 'draft' && targetsNobody(item)) {
      const ok = await showConfirm(
        `"${item.title}" reaches nobody yet. Publish it anyway? Choose who sees it to send it to teachers.`,
        { title: 'Publish', confirmLabel: 'Publish' }
      );
      if (!ok) return;
    }
    if (item.status === 'published') {
      const ok = await showConfirm(
        `Unpublish "${item.title}"? Teachers can no longer find it. Teachers who already added it keep their copy and still get corrections.`,
        { title: 'Unpublish', confirmLabel: 'Unpublish', variant: 'warning' }
      );
      if (!ok) return;
    }
    await withBusy(item.id, () =>
      setDistrictLibraryStatus(
        item.id,
        item.status === 'published' ? 'draft' : 'published',
        user.uid
      )
    );
  };

  const remove = async (item: DistrictLibraryItem) => {
    const ok = await showConfirm(
      `Delete "${item.title}"? Teachers who added it keep their copy as it is now and assigned quizzes keep working, but corrections stop. Nobody else can find it.`,
      { title: 'Delete', confirmLabel: 'Delete', variant: 'danger' }
    );
    if (!ok) return;
    await withBusy(item.id, () => deleteDistrictLibraryItem(item.id));
  };

  const plan = pending
    ? planPackageUpload(
        pending.pkg.contents.manifest.entries.filter(
          (e) => !pending.onlyId || e.id === pending.onlyId
        ),
        byId
      )
    : [];
  const blocked = pending
    ? checkPackageUpload(
        pending.pkg.contents.manifest,
        pending.pkg.contents.files,
        byId,
        pending.onlyId ? new Set([pending.onlyId]) : undefined
      )
    : [];
  const uploadingIds = new Set(progress ? plan.map((p) => p.entry.id) : []);
  const folderOptions: { id: string; label: string }[] = [];
  const addOptions = (parentId: string | null) => {
    for (const f of childFolders(folders, parentId)) {
      folderOptions.push({
        id: f.id,
        label: folderChain(folders, f.id)
          .map((c) => c.name)
          .join(' / '),
      });
      addOptions(f.id);
    }
  };
  addOptions(null);

  return (
    <div className="p-6 max-w-4xl">
      <div className="flex flex-wrap items-center gap-3 mb-2">
        <Library className="w-5 h-5 text-brand-blue-primary" aria-hidden />
        <h3 className="text-lg font-bold text-slate-900">District library</h3>
        <Button
          type="button"
          onClick={() => pickFile()}
          disabled={!!pending || !!progress}
          {...tourAttr('admin.district-library.upload')}
          textCase="sentence"
          className="ml-auto"
        >
          <Upload className="w-4 h-4" aria-hidden />
          Upload package file
        </Button>
        {/* no-tour-anchor: hidden file input opened by the Upload and Replace buttons */}
        <input
          ref={fileInput}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void onFile(file);
          }}
        />
      </div>
      <p className="text-sm text-slate-600 mb-4">
        Only staff in the district can open these items. New items start as
        drafts.
      </p>

      {problems && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3"
        >
          <p className="text-sm font-semibold text-red-800">
            This package can&apos;t be used.
          </p>
          <ul className="mt-1 list-disc pl-5 text-xs text-red-700 max-h-48 overflow-y-auto">
            {problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {message && (
        <p className="mb-4 text-sm font-semibold text-emerald-700">{message}</p>
      )}
      {actionError && (
        <p role="alert" className="mb-4 text-sm text-red-600">
          {actionError}
        </p>
      )}
      {failed.length > 0 && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3"
        >
          <p className="text-sm font-semibold text-red-800">
            {failed.length === 1
              ? '1 item was not saved.'
              : `${failed.length} items were not saved.`}{' '}
            Fix the package or try again.
          </p>
          <ul className="mt-1 list-disc pl-5 text-xs text-red-700 max-h-48 overflow-y-auto">
            {failed.map((f) => (
              <li key={f.id}>
                {f.title}: {f.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {pending && (
        <section className="mb-6 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <h4 className="text-sm font-bold text-slate-900">
            {pending.pkg.contents.manifest.title}
          </h4>
          <p className="text-xs text-slate-500">
            {pending.fileName} · made{' '}
            {formatMonthDayYear(pending.pkg.contents.manifest.generatedAt)}
          </p>
          <ul className="mt-3 divide-y divide-slate-200 border-y border-slate-200">
            {plan.map(({ entry, action }) => {
              const change = pending.changes[entry.id];
              const problem = blocked.find((b) => b.id === entry.id);
              return (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <span className="min-w-0 text-slate-800">
                    <span className="block truncate">{entry.title}</span>
                    {change &&
                      (change.removed.length > 0 ||
                        change.added.length > 0) && (
                        <span
                          className="block text-xs text-slate-500"
                          title={[
                            change.removed.length > 0
                              ? `Removed: ${change.removed.join(', ')}`
                              : '',
                            change.added.length > 0
                              ? `Added: ${change.added.join(', ')}`
                              : '',
                          ]
                            .filter(Boolean)
                            .join('\n')}
                        >
                          {change.removed.length > 0 && (
                            <span className="font-semibold text-red-700">
                              {change.removed.length} removed
                            </span>
                          )}
                          {change.removed.length > 0 &&
                            change.added.length > 0 &&
                            ' · '}
                          {change.added.length > 0 &&
                            `${change.added.length} added`}
                        </span>
                      )}
                    {problem && (
                      <span className="block text-xs text-red-700">
                        {problem.message}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                    {entry.kind === 'quiz' ? 'Quiz' : 'Bank'} ·{' '}
                    {entry.questionCount} q ·{' '}
                    <span
                      className={
                        action === 'add'
                          ? 'font-semibold text-emerald-700'
                          : 'font-semibold text-amber-700'
                      }
                    >
                      {action === 'add' ? 'New' : 'Replaces current'}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
          {pending.pkg.warnings.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-amber-700">
              {pending.pkg.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          {plan.some((p) => p.action === 'update') && (
            <p className="mt-2 text-xs text-slate-600">
              A correction reaches a teacher&apos;s copy the next time they open
              Quiz with Drive connected. An existing assignment keeps its
              questions unless the teacher chooses Sync to latest.
            </p>
          )}
          {plan.some((p) => p.action === 'add') && (
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
              Put new items in
              <Select
                value={uploadFolder ?? ''}
                onChange={(next) => setUploadFolder(next || null)}
                disabled={!!progress}
                anchor={tourAttr('admin.district-library.upload-folder')}
                className="w-auto"
              >
                <option value="">Top level</option>
                {folderOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <div className="mt-3 flex items-center gap-2">
            <Button
              type="button"
              onClick={() => void runUpload()}
              disabled={!!progress || blocked.length > 0}
              {...tourAttr('admin.district-library.confirm-upload')}
              textCase="sentence"
            >
              {progress && <Spinner size="sm" />}
              {progress
                ? `Saving ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`
                : 'Add to library'}
            </Button>
            <Button
              type="button"
              onClick={() => setPending(null)}
              disabled={!!progress}
              {...tourAttr('admin.district-library.cancel-upload')}
              variant="quiet"
              textCase="sentence"
            >
              Cancel
            </Button>
          </div>
        </section>
      )}

      {loading ? (
        <PageSkeleton
          layout="list"
          toolbar={false}
          padded={false}
          plain
          rows={3}
          label="Loading…"
        />
      ) : error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : user ? (
        <DistrictLibraryFolderView
          uid={user.uid}
          items={items}
          folders={folders}
          audiences={audiences}
          buildings={buildings}
          buildingName={buildingName}
          place={place}
          onPlaceChange={setPlace}
          isBusy={(id) => busyId === id || uploadingIds.has(id)}
          replaceDisabled={!!pending}
          onTogglePublished={(item) => void togglePublished(item)}
          onReplace={(id) => pickFile(id)}
          onRemove={(item) => void remove(item)}
          onError={setActionError}
        />
      ) : null}
    </div>
  );
};

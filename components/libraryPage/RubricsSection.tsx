// Library page > Rubrics: the teacher's rubric library; a rubric opens as a page.
import React, { useRef, useState } from 'react';
import {
  ClipboardCheck,
  Copy,
  FilePlus2,
  FileSpreadsheet,
  Link2,
  Loader2,
  Pencil,
  Printer,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Rubric } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import { useRubrics, type UseRubricsResult } from '@/hooks/useRubrics';
import { useRubricLevelOrder } from '@/hooks/useRubricLevelOrder';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { LibraryToolbar } from '@/components/common/library/LibraryToolbar';
import { LibraryGrid } from '@/components/common/library/LibraryGrid';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import {
  LIBRARY_ITEM_NOUNS,
  useLibraryDeleteConfirm,
} from '@/components/common/library/useLibraryDeleteConfirm';
import type { LibrarySortDir } from '@/components/common/library/types';
import { RubricTableModal } from '@/components/widgets/QuizWidget/components/RubricTableModal';
import { tourAttr } from '@/config/tourAnchors';
import { blankRubric } from '@/utils/rubricBlank';
import { parseRubricCsv } from '@/utils/rubricCsv';
import { rubricTotalPoints } from '@/utils/rubricPoints';
import { validateRubric } from '@/utils/rubricValidate';
import { printRubric } from '@/utils/rubricPrint';
import { copyText } from '@/utils/copyText';
import { librarySharePath, parseLibraryShareLink } from '@/utils/shareRoutes';

const plural = (n: number, one: string, other: string) =>
  `${n} ${n === 1 ? one : other}`;

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });

const rubricSubtitle = (r: Rubric) =>
  [
    plural(r.criteria.length, 'category', 'categories'),
    plural(rubricTotalPoints(r), 'point', 'points'),
    `Updated ${fmtDate(r.updatedAt)}`,
  ].join(' · ');

const shareIdFrom = (input: string): string => {
  const trimmed = input.trim();
  const link = parseLibraryShareLink(trimmed);
  if (link) return link.shareId;
  const segments = trimmed.split(/[?#]/)[0].split('/').filter(Boolean);
  return segments[segments.length - 1] ?? '';
};

type OpenRubric = { rubric: Rubric; editing: boolean };

/** `source` replaces the live library, for the dev page. */
export const RubricsSection: React.FC<{ source?: UseRubricsResult }> = ({
  source,
}) => {
  const { user, canAccessFeature } = useAuth();
  const canPrint = canAccessFeature('rubric-print');
  const { addToast } = useDashboard();
  const { showPrompt } = useDialog();
  const confirmDelete = useLibraryDeleteConfirm();
  const [order, switchOrder] = useRubricLevelOrder();
  const live = useRubrics(source ? undefined : user?.uid);
  const {
    rubrics,
    loading,
    error,
    saveRubric,
    deleteRubric,
    shareRubric,
    importSharedRubric,
  } = source ?? live;
  const [open, setOpen] = useState<OpenRubric | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: LibrarySortDir }>({
    key: 'updated',
    dir: 'desc',
  });
  const fileRef = useRef<HTMLInputElement>(null);

  const { duplicate } = useLibraryDuplicate<Rubric>({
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
    addToast,
    errorMessage: 'That rubric could not be duplicated.',
  });

  const save = async (rubric: Rubric) => {
    const problem = validateRubric(rubric)[0];
    if (problem) throw new Error(problem);
    await saveRubric(rubric);
    // A saved rubric reopens in its view, with the newest copy.
    setOpen((o) => (o && !o.editing ? { rubric, editing: false } : o));
  };

  const share = async (rubric: Rubric) => {
    try {
      const shareId = await shareRubric(rubric.id);
      const url = `${window.location.origin}${librarySharePath('rubric', shareId)}`;
      if (await copyText(url)) addToast('Share link copied.', 'success');
      else addToast(`Couldn't copy the link. Copy it here: ${url}`, 'error');
    } catch {
      addToast("Couldn't share this rubric. Try again.", 'error');
    }
  };

  const remove = async (rubric: Rubric) => {
    const ok = await confirmDelete({
      titles: [rubric.title],
      noun: LIBRARY_ITEM_NOUNS.rubric,
      detail: 'Questions already using this rubric keep their copy.',
    });
    if (!ok) return;
    try {
      await deleteRubric(rubric.id);
    } catch {
      addToast("Couldn't delete this rubric. Try again.", 'error');
    }
  };

  const importLink = async () => {
    const input = await showPrompt('Paste a rubric share link or code.', {
      title: 'Import a shared rubric',
      placeholder: 'Share link or code',
      confirmLabel: 'Import',
    });
    if (!input?.trim()) return;
    try {
      const imported = await importSharedRubric(shareIdFrom(input));
      addToast(`Imported "${imported.title}".`, 'success');
    } catch {
      addToast("Couldn't import that rubric. Check the link.", 'error');
    }
  };

  const importCsv = async (file: File) => {
    const result = parseRubricCsv(await file.text());
    if (!result.rubric) {
      const first = result.errors[0];
      addToast(
        first
          ? `Line ${first.line}: ${first.reason}`
          : "Couldn't read that file.",
        'error'
      );
      return;
    }
    setOpen({
      rubric: {
        ...blankRubric(),
        title: result.rubric.title?.trim() ?? '',
        criteria: result.rubric.criteria,
      },
      editing: true,
    });
  };

  if (open) {
    return (
      <div
        className="fixed inset-0 z-modal flex flex-col bg-white"
        role="dialog"
        aria-modal="true"
        aria-label={open.rubric.title || 'New rubric'}
      >
        <RubricTableModal
          key={open.rubric.id}
          rubric={open.rubric}
          order={order}
          onOrderChange={switchOrder}
          scores={new Map()}
          onClose={() => setOpen(null)}
          onSave={save}
          initialEditing={open.editing}
          editStructure
          asPage={{ backLabel: 'Back to Rubrics' }}
        />
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const items = rubrics
    .filter((r) => r.title.toLowerCase().includes(q))
    .sort((a, b) => {
      const cmp =
        sort.key === 'title'
          ? a.title.localeCompare(b.title)
          : a.updatedAt - b.updatedAt;
      return sort.dir === 'asc' ? cmp : -cmp;
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4 md:px-6 md:pt-6">
        <h2 className="grow text-lg font-bold text-slate-800">Rubrics</h2>
        <OverflowMenu
          ariaLabel="Import"
          items={[
            {
              id: 'csv',
              label: 'CSV file',
              icon: FileSpreadsheet,
              onClick: () => fileRef.current?.click(),
            },
            {
              id: 'link',
              label: 'Share link',
              icon: Link2,
              onClick: () => void importLink(),
            },
          ]}
          triggerAnchor={tourAttr('library-page.import')}
          tourId="library-page.import-option"
          tourScope="library-page"
          triggerClassName="gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
          triggerContent={
            <>
              <Upload className="h-4 w-4" aria-hidden />
              Import
            </>
          }
        />
        {/* no-tour-anchor: hidden file input opened by the Import menu */}
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          aria-label="Import rubric CSV"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void importCsv(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => setOpen({ rubric: blankRubric(), editing: true })}
          {...tourAttr('library-page.new-rubric')}
          className="flex items-center gap-1.5 rounded-lg bg-brand-blue-primary px-3 py-2 text-sm font-bold text-white hover:bg-brand-blue-dark"
        >
          <FilePlus2 className="h-4 w-4" aria-hidden />
          New rubric
        </button>
      </div>
      <div className="px-4 pt-3 md:px-6">
        <LibraryToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search rubrics"
          widgetType="rubrics"
          sort={sort}
          sortOptions={[
            { key: 'updated', label: 'Last updated', defaultDir: 'desc' },
            { key: 'title', label: 'Title' },
          ]}
          onSortChange={setSort}
        />
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-2 md:px-6"
        style={{ containerType: 'inline-size' }}
      >
        {loading ? (
          <div className="grid place-items-center py-16">
            <Loader2
              className="h-8 w-8 animate-spin text-brand-blue-primary"
              aria-label="Loading"
            />
          </div>
        ) : error ? (
          <p className="py-16 text-center text-sm font-semibold text-slate-600">
            Couldn&apos;t load your rubrics. Reload the page.
          </p>
        ) : (
          <LibraryGrid<Rubric>
            items={items}
            getId={(r) => r.id}
            layout="list"
            dragDisabled
            emptyState={
              <div className="py-16 text-center">
                <p className="text-base font-bold text-slate-800">
                  {q ? 'No rubrics match' : 'No rubrics yet'}
                </p>
                {!q && (
                  <p className="mt-1 text-sm text-slate-500">
                    Select New rubric to make one.
                  </p>
                )}
              </div>
            }
            renderCard={(r, index) => (
              <LibraryItemCard<Rubric>
                key={r.id}
                id={r.id}
                title={r.title || 'Untitled rubric'}
                subtitle={rubricSubtitle(r)}
                tourIndex={index}
                tourWidgetType="rubrics"
                thumbnail={
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-blue-lighter">
                    <ClipboardCheck
                      className="h-4.5 w-4.5 text-brand-blue-primary"
                      aria-hidden
                    />
                  </div>
                }
                primaryAction={{
                  label: 'Edit',
                  icon: Pencil,
                  onClick: () => setOpen({ rubric: r, editing: true }),
                }}
                secondaryActions={[
                  ...(canPrint
                    ? [
                        {
                          id: 'print',
                          label: 'Print',
                          icon: Printer,
                          onClick: () => printRubric(r, order),
                        },
                      ]
                    : []),
                  {
                    id: 'share',
                    label: 'Share',
                    icon: Share2,
                    onClick: () => void share(r),
                  },
                  {
                    id: 'duplicate',
                    label: 'Duplicate',
                    icon: Copy,
                    onClick: () => void duplicate(r),
                  },
                  {
                    id: 'delete',
                    label: 'Delete',
                    icon: Trash2,
                    destructive: true,
                    onClick: () => void remove(r),
                  },
                ]}
                viewMode="list"
                sortable={false}
                onClick={() => setOpen({ rubric: r, editing: false })}
              />
            )}
          />
        )}
      </div>
    </div>
  );
};

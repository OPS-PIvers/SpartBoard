// Library page > Rubrics: the teacher's rubric library; a rubric opens as a page.
import React, { useState } from 'react';
import {
  ClipboardCheck,
  Copy,
  FilePlus2,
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
import { useRubrics, type UseRubricsResult } from '@/hooks/useRubrics';
import { useLibraryPageItem } from './useLibraryPageItem';
import { useRubricLevelOrder } from '@/hooks/useRubricLevelOrder';
import { LibraryShell } from '@/components/common/library/LibraryShell';
import { LibraryToolbar } from '@/components/common/library/LibraryToolbar';
import { LibraryGrid } from '@/components/common/library/LibraryGrid';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { LIBRARY_ITEM_NOUNS } from '@/components/common/library/useLibraryDeleteConfirm';
import { useLibraryDelete } from '@/components/common/library/useLibraryDelete';
import type { LibrarySortDir } from '@/components/common/library/types';
import { RubricTableModal } from '@/components/widgets/QuizWidget/components/RubricTableModal';
import { blankRubric } from '@/utils/rubricBlank';
import { rubricTotalPoints } from '@/utils/rubricPoints';
import { validateRubric } from '@/utils/rubricValidate';
import { printRubric } from '@/utils/rubricPrint';
import { copyText } from '@/utils/copyText';
import { librarySharePath } from '@/utils/shareRoutes';
import type { RubricFromSend } from '@/utils/import/rubricFromSend';
import { RubricImportWizard } from '@/components/import/RubricImportWizard';
import {
  FIXTURE_RUBRIC_AI,
  useRubricAiImport,
} from '@/hooks/useRubricAiImport';
import {
  RubricImportFlow,
  type RubricImportJob,
} from '@/components/import/RubricImportFlow';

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

type OpenRubric =
  { rubric: Rubric; editing: boolean } | { job: RubricImportJob; id: string };

/** `source` replaces the live library, for the dev page. */
export const RubricsSection: React.FC<{ source?: UseRubricsResult }> = ({
  source,
}) => {
  const { user } = useAuth();
  const { addToast } = useDashboard();
  const [order, switchOrder] = useRubricLevelOrder();
  const live = useRubrics(source ? undefined : user?.uid);
  const { rubrics, loading, error, saveRubric, deleteRubric, shareRubric } =
    source ?? live;
  const [open, setOpen] = useLibraryPageItem<OpenRubric>();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: LibrarySortDir }>({
    key: 'updated',
    dir: 'desc',
  });
  const [importOpen, setImportOpen] = useState(false);
  const liveAi = useRubricAiImport();
  // The dev page (fixture `source`) always offers it; its AI call is stubbed by the screenshot script.
  const rubricAi = source ? FIXTURE_RUBRIC_AI : liveAi;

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
    if (open && 'rubric' in open && !open.editing)
      setOpen({ rubric, editing: false });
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

  const { deleteOne } = useLibraryDelete<Rubric>({
    noun: LIBRARY_ITEM_NOUNS.rubric,
    titleOf: (r) => r.title || 'Untitled rubric',
    remove: (r) => deleteRubric(r.id),
    addToast,
    detail: () => 'Questions already using this rubric keep their copy.',
  });

  const reviewImport = (read: RubricFromSend) =>
    setOpen({ job: { ready: read }, id: crypto.randomUUID() });

  const importing =
    open && 'job' in open ? (
      <RubricImportFlow
        key={open.id}
        job={open.job}
        onCancel={() => setOpen(null)}
        onError={(message) => addToast(message, 'error')}
        onSave={async (rubric) => {
          await saveRubric(rubric);
          setOpen(null);
          addToast(
            `“${rubric.title}” saved to your rubric library.`,
            'success'
          );
        }}
        asPage={{ backLabel: 'Back to Rubrics' }}
      />
    ) : null;

  if (open && 'rubric' in open) {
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
    <div className="relative min-h-0 flex-1" style={{ containerType: 'size' }}>
      <RubricImportWizard
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        ai={rubricAi}
        onRead={reviewImport}
      />
      {importing}
      <LibraryShell
        widgetLabel="Rubrics"
        pageTitle="Rubrics"
        tab="library"
        onTabChange={() => undefined}
        secondaryActions={[
          {
            label: 'Import',
            icon: Upload,
            onClick: () => setImportOpen(true),
          },
        ]}
        primaryAction={{
          label: 'New rubric',
          icon: FilePlus2,
          onClick: () => setOpen({ rubric: blankRubric(), editing: true }),
        }}
        toolbarSlot={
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
        }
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
                  {
                    id: 'print',
                    label: 'Print',
                    icon: Printer,
                    onClick: () => printRubric(r, order),
                  },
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
                    onClick: () => void deleteOne(r),
                  },
                ]}
                viewMode="list"
                sortable={false}
                onClick={() => setOpen({ rubric: r, editing: true })}
              />
            )}
          />
        )}
      </LibraryShell>
    </div>
  );
};

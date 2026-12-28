import { SortIcon } from './SortIcon';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import React, { useEffect, useMemo, useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { httpsCallable } from 'firebase/functions';
import { AlertTriangle } from 'lucide-react';
import { functions } from '@/config/firebase';
import { Modal } from '@/components/common/Modal';
import { logError } from '@/utils/logError';
import { formatRelativeTime } from './overviewMetrics';
import {
  studentsForCategory,
  type ActiveStudentsResponse,
  type StudentKpiCategory,
} from './activeStudents';
import { SearchField } from '@/components/common/SearchField';

const TITLES: Record<StudentKpiCategory, string> = {
  monthlyStudents: 'Monthly Active Students',
  weeklyStudents: 'Weekly Active Students',
  dailyStudents: 'Daily Active Students',
};

const NAME_MISSING = 'Name unavailable';

type SortKey = 'name' | 'teachers' | 'lastActive';

export const ActiveStudentsModal: React.FC<{
  orgId: string;
  category: StudentKpiCategory;
  onClose: () => void;
}> = ({ orgId, category, onClose }) => {
  const [result, setResult] = useState<ActiveStudentsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    let cancelled = false;
    const callable = httpsCallable<{ orgId: string }, ActiveStudentsResponse>(
      functions,
      'getActiveStudentsV1',
      { timeout: 110_000 }
    );
    callable({ orgId })
      .then((res) => {
        if (!cancelled) setResult(res.data);
      })
      .catch((err: unknown) => {
        logError('ActiveStudentsModal.load', err);
        if (!cancelled) {
          const code = (err as { code?: string }).code ?? '';
          setError(
            code.endsWith('permission-denied')
              ? 'Only district admins can view the student list.'
              : 'Could not load the student list. Try again later.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  const categoryRows = useMemo(
    () =>
      result ? studentsForCategory(result.students, category, result.asOf) : [],
    [result, category]
  );

  const displayRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? categoryRows.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.teachers.some((t) => t.toLowerCase().includes(q))
        )
      : [...categoryRows];
    list.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'name':
          if (!a.name !== !b.name) return a.name ? -1 : 1;
          cmp = a.name.localeCompare(b.name);
          break;
        case 'teachers':
          cmp = (a.teachers[0] ?? '').localeCompare(b.teachers[0] ?? '');
          break;
        case 'lastActive':
          cmp = a.lastSignInMs - b.lastSignInMs;
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [categoryRows, search, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const headerClass =
    'text-left px-4 py-2.5 font-semibold text-slate-600 cursor-pointer select-none hover:bg-slate-100 transition-colors';

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={TITLES[category]}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 pb-4">
        {error ? (
          <p className="flex items-center gap-2 text-sm text-red-700">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </p>
        ) : !result ? (
          <PageSkeleton
            layout="list"
            toolbar={false}
            padded={false}
            plain
            rows={5}
            label="Loading students…"
          />
        ) : (
          <>
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search by student or teacher…"
              anchor={tourAttr('admin.analytics.active-students-search')}
            />

            <p className="text-xs text-slate-500">
              Showing {displayRows.length.toLocaleString()} of{' '}
              {categoryRows.length.toLocaleString()} students
              {result.partial && ', some names could not be loaded'}
            </p>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th
                      className={headerClass}
                      onClick={() => handleSort('name')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Student{' '}
                        <SortIcon active={sortKey === 'name'} dir={sortDir} />
                      </span>
                    </th>
                    <th
                      className={headerClass}
                      onClick={() => handleSort('teachers')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Teachers{' '}
                        <SortIcon
                          active={sortKey === 'teachers'}
                          dir={sortDir}
                        />
                      </span>
                    </th>
                    <th
                      className={headerClass}
                      onClick={() => handleSort('lastActive')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Last Active{' '}
                        <SortIcon
                          active={sortKey === 'lastActive'}
                          dir={sortDir}
                        />
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {displayRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={3}
                        className="text-center py-8 text-slate-500 text-sm"
                      >
                        No students match the current filters.
                      </td>
                    </tr>
                  ) : (
                    displayRows.map((r, i) => (
                      <tr
                        key={`${r.name}-${r.lastSignInMs}-${i}`}
                        className="border-b border-slate-100 hover:bg-slate-50 transition-colors"
                      >
                        <td
                          className={`px-4 py-2.5 font-medium ${r.name ? 'text-slate-800' : 'text-slate-500'}`}
                        >
                          {r.name || NAME_MISSING}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {r.teachers.length > 0 ? r.teachers.join(', ') : '—'}
                        </td>
                        <td
                          className="px-4 py-2.5 text-slate-600 whitespace-nowrap"
                          title={new Date(r.lastSignInMs).toLocaleString()}
                        >
                          {formatRelativeTime(r.lastSignInMs)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

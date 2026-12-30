import React, { useMemo, useState } from 'react';
import { Copy, Download, Send } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/common/Modal';
import { SearchField } from '@/components/common/SearchField';
import { Select } from '@/components/common/Select';
import { downloadCsv } from '@/utils/quizResultsCsv';
import { useBuildingNames } from './buildingNames';
import type { KpiUser } from './analyticsData';
import { ANALYTICS_NUMBER } from './analyticsTheme';
import { formatRelativeTime, lastActiveOf } from './overviewMetrics';
import { SortIcon } from './SortIcon';
import { peopleCsv } from './peopleCsv';
import { GroupMessageForm } from './GroupMessageForm';

type SortKey = 'email' | 'building' | 'lastActive';

const PersonRow = React.memo(function PersonRow({
  user,
  nameOf,
  lastActive,
}: {
  user: KpiUser;
  nameOf: (id: string) => string;
  lastActive: string;
}) {
  const places = user.buildings.map(nameOf).join(', ') || 'No building';
  const at = lastActiveOf(user);
  return (
    <tr>
      <td className="py-2.5 pr-4 font-medium text-slate-800 [overflow-wrap:anywhere]">
        {user.email}
        <span className="block font-normal text-slate-500 sm:hidden">
          {places}
        </span>
      </td>
      <td className="hidden py-2.5 pr-4 text-slate-600 sm:table-cell">
        {places}
      </td>
      <td
        className="py-2.5 whitespace-nowrap text-slate-600"
        title={at > 0 ? new Date(at).toLocaleString() : undefined}
      >
        {lastActive}
      </td>
    </tr>
  );
});

export const PeopleModal: React.FC<{
  title: string;
  users: KpiUser[];
  onClose: () => void;
}> = ({ title, users, onClose }) => {
  const { nameOf } = useBuildingNames();
  const [search, setSearch] = useState('');
  const [building, setBuilding] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('email');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [copied, setCopied] = useState(false);
  const [composing, setComposing] = useState(false);

  const buildingOptions = useMemo(() => {
    const ids = new Set(
      users.flatMap((u) => (u.buildings.length > 0 ? u.buildings : ['none']))
    );
    return [...ids].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  }, [users, nameOf]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const buildingText = (u: KpiUser) => u.buildings.map(nameOf).join(', ');
    return users
      .filter(
        (u) =>
          (!q || u.email.toLowerCase().includes(q)) &&
          (building === 'all' ||
            (building === 'none'
              ? u.buildings.length === 0
              : u.buildings.includes(building)))
      )
      .sort((a, b) => {
        const cmp =
          sortKey === 'email'
            ? a.email.localeCompare(b.email)
            : sortKey === 'building'
              ? buildingText(a).localeCompare(buildingText(b))
              : lastActiveOf(a) - lastActiveOf(b);
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [users, search, building, sortKey, sortDir, nameOf]);

  const sortBy = (key: SortKey) => {
    if (key === sortKey) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const header = (label: string, key: SortKey, className = '') => (
    <th
      scope="col"
      aria-sort={
        sortKey === key
          ? sortDir === 'asc'
            ? 'ascending'
            : 'descending'
          : 'none'
      }
      className={`py-2.5 pr-4 text-left font-semibold text-slate-600 ${className}`}
    >
      <button
        {...tourFieldAttr('admin.analytics.user-sort', 'admin', key)}
        type="button"
        onClick={() => sortBy(key)}
        className="inline-flex items-center gap-1 transition-colors hover:text-slate-900"
      >
        {label} <SortIcon active={sortKey === key} dir={sortDir} />
      </button>
    </th>
  );

  const copyEmails = () => {
    void navigator.clipboard
      .writeText(shown.map((u) => u.email).join(', '))
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };

  if (composing) {
    return (
      <Modal
        isOpen
        onClose={onClose}
        title={`Message ${ANALYTICS_NUMBER.format(shown.length)} staff`}
        maxWidth="max-w-3xl"
      >
        <GroupMessageForm
          emails={shown.map((u) => u.email)}
          onBack={() => setComposing(false)}
        />
      </Modal>
    );
  }

  return (
    <Modal isOpen onClose={onClose} title={title} maxWidth="max-w-3xl">
      <div className="space-y-4 pb-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <SearchField
            value={search}
            onChange={(next) => {
              setSearch(next);
              setCopied(false);
            }}
            placeholder="Search by email"
            anchor={tourAttr('admin.analytics.user-search')}
            className="flex-1"
          />
          <Select
            anchor={tourAttr('admin.analytics.user-building-filter')}
            aria-label="Filter by building"
            value={building}
            onChange={(next) => {
              setBuilding(next);
              setCopied(false);
            }}
            className="sm:w-auto"
          >
            <option value="all">All buildings</option>
            {buildingOptions.map((id) => (
              <option key={id} value={id}>
                {nameOf(id)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600" aria-live="polite">
            {ANALYTICS_NUMBER.format(shown.length)} of{' '}
            {ANALYTICS_NUMBER.format(users.length)} staff
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              {...tourAttr('admin.analytics.copy-emails')}
              variant="secondary"
              size="sm"
              textCase="sentence"
              disabled={shown.length === 0}
              onClick={copyEmails}
            >
              <Copy className="h-4 w-4" aria-hidden />
              {copied ? 'Copied' : 'Copy emails'}
            </Button>
            <Button
              {...tourAttr('admin.analytics.download-names')}
              variant="secondary"
              size="sm"
              textCase="sentence"
              disabled={shown.length === 0}
              onClick={() => downloadCsv(peopleCsv(shown, nameOf), title)}
            >
              <Download className="h-4 w-4" aria-hidden />
              Download list
            </Button>
            <Button
              {...tourAttr('admin.analytics.message-group')}
              variant="primary"
              size="sm"
              textCase="sentence"
              disabled={shown.length === 0}
              onClick={() => setComposing(true)}
            >
              <Send className="h-4 w-4" aria-hidden />
              Message group
            </Button>
          </div>
        </div>
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200">
            <tr>
              {header('Email', 'email')}
              {header('Building', 'building', 'hidden sm:table-cell')}
              {header('Last active', 'lastActive', 'pr-0')}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((u) => (
              <PersonRow
                key={u.email}
                user={u}
                nameOf={nameOf}
                lastActive={formatRelativeTime(lastActiveOf(u))}
              />
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="py-6 text-center text-sm text-slate-500">
            No staff match these filters.
          </p>
        )}
      </div>
    </Modal>
  );
};

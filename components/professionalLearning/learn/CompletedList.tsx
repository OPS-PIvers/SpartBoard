import React, { useState } from 'react';
import { Check, Copy, Printer } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { PELSB_CATEGORIES } from '@/config/professionalLearningModules';
import { matchesSearch } from '@/config/professionalLearning';
import { ListFilterBar } from '../ListFilterBar';
import { Button } from '@/components/common/Button';
import { usePageFrame } from '@/hooks/usePageFrame';
import { copyText } from '@/utils/copyText';
import {
  ROW_OPEN_INNER_CONTROLS,
  ROW_OPEN_STRETCH,
} from '@/components/common/rowOpen';
import { logError } from '@/utils/logError';
import { printHtmlDocument } from '@/utils/printHtmlDocument';
import { hoursText } from '@/config/professionalLearningDelivery';
import {
  certificateDocument,
  keepCertifiedText,
  type LearningRecord,
} from '@/config/professionalLearningRecords';
import type { LearnerData } from '../useLearnerData';
import { EmptyState, ModuleList } from './ModuleRow';
import { LicensureCard } from './LicensureCard';
import { formatMonthDayYear as dateText } from '@/utils/formatDates';

interface Props {
  data: LearnerData;
  onOpen: (moduleId: string) => void;
  onOpenPath: (pathId: string) => void;
}

const RecordRow: React.FC<{
  record: LearningRecord;
  onOpen: (() => void) | null;
}> = ({ record, onOpen }) => {
  const framed = usePageFrame();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const print = () => {
    setError('');
    try {
      printHtmlDocument({
        ...certificateDocument(record, window.location.origin),
        awaitImages: true,
        beforePrint: () => undefined,
      });
    } catch (err) {
      logError('ProfessionalLearning certificate', err);
      setError('The certificate couldn’t open. Allow pop-ups and try again.');
    }
  };

  const copy = async () => {
    setError('');
    const ok = await copyText(keepCertifiedText(record), (err) =>
      logError('ProfessionalLearning copy', err)
    );
    if (!ok) {
      setError('Couldn’t copy. Try again.');
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const isPath = record.kind === 'path';
  const count = record.moduleTitles.length;
  const facts = isPath
    ? [
        'Path',
        record.hours > 0
          ? hoursText(record.hours)
          : `${count} ${count === 1 ? 'module' : 'modules'}`,
      ]
    : [hoursText(record.hours)];
  const summary = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-sm font-semibold text-slate-900">
        {record.title || (isPath ? 'Untitled path' : 'Untitled module')}
      </span>
      <span className="truncate text-xs text-slate-600">
        {[...facts, `Completed ${dateText(record.completedAt)}`]
          .concat(record.score !== null ? [`Score ${record.score}%`] : [])
          .join(' · ')}
      </span>
    </span>
  );

  return (
    <li
      className={`${onOpen ? 'relative cursor-pointer ' : ''}flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3 ${framed ? 'px-3' : 'px-4'}`}
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className={`flex min-w-0 flex-1 items-center gap-3 text-left [-webkit-tap-highlight-color:transparent] ${ROW_OPEN_STRETCH}`}
          {...(isPath
            ? tourFieldAttr('learning.path-open', 'learning', record.moduleId)
            : tourFieldAttr(
                'learning.module-open',
                'learning',
                record.moduleId
              ))}
        >
          {summary}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3">{summary}</div>
      )}
      <div
        className={`flex shrink-0 flex-wrap items-center gap-2 ${onOpen ? ROW_OPEN_INNER_CONTROLS : ''}`}
      >
        <Button
          variant="outline"
          size="sm"
          textCase="sentence"
          icon={<Printer className="h-4 w-4" aria-hidden />}
          onClick={print}
          {...tourFieldAttr(
            'learning.record-certificate',
            'learning',
            record.id
          )}
        >
          Certificate
        </Button>
        <Button
          variant="outline"
          size="sm"
          textCase="sentence"
          icon={
            copied ? (
              <Check className="h-4 w-4" aria-hidden />
            ) : (
              <Copy className="h-4 w-4" aria-hidden />
            )
          }
          onClick={() => void copy()}
          {...tourFieldAttr('learning.record-copy', 'learning', record.id)}
        >
          {copied ? 'Copied' : 'Copy for Keep Certified'}
        </Button>
      </div>
      {error && (
        <p
          role="alert"
          className="text-xs text-brand-red-primary sm:basis-full"
        >
          {error}
        </p>
      )}
    </li>
  );
};

export const CompletedList: React.FC<Props> = ({
  data,
  onOpen,
  onOpenPath,
}) => {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const records = [...(data.records ?? [])].sort(
    (a, b) => b.completedAt - a.completedAt
  );
  const shown = records.filter(
    (r) =>
      (!kind || (kind === 'path') === (r.kind === 'path')) &&
      (!category || r.category === category) &&
      matchesSearch(search, r.title, r.objective, r.provider)
  );

  const licensure =
    data.licensure !== undefined ? (
      <LicensureCard profile={data.licensure} records={records} />
    ) : null;
  if (records.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        {licensure}
        <EmptyState
          title="Nothing completed yet"
          line="Finished modules appear here."
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {licensure}
      <ListFilterBar
        search={search}
        onSearch={setSearch}
        placeholder="Search completed learning"
        anchor={tourAttr('learning.completed-search')}
        clearAnchor={tourAttr('learning.completed-search-clear')}
        filters={[
          {
            value: kind,
            onChange: setKind,
            options: [
              { value: '', label: 'Modules and paths' },
              { value: 'module', label: 'Modules' },
              { value: 'path', label: 'Paths' },
            ],
            label: 'Type',
            anchor: tourAttr('learning.completed-type'),
          },
          {
            value: category,
            onChange: setCategory,
            options: [
              { value: '', label: 'All categories' },
              ...PELSB_CATEGORIES.map((c) => ({
                value: c.id,
                label: `${c.id} · ${c.label}`,
              })),
            ],
            label: 'Category',
            anchor: tourAttr('learning.completed-category'),
          },
        ]}
      />
      {shown.length === 0 ? (
        <EmptyState
          title="No matching learning"
          line="Change the search or filters to see more."
        />
      ) : (
        <ModuleList>
          {shown.map((record) => (
            <RecordRow
              key={record.id}
              record={record}
              onOpen={
                record.kind === 'path'
                  ? data.paths?.has(record.moduleId)
                    ? () => onOpenPath(record.moduleId)
                    : null
                  : data.modules?.has(record.moduleId)
                    ? () => onOpen(record.moduleId)
                    : null
              }
            />
          ))}
        </ModuleList>
      )}
    </div>
  );
};

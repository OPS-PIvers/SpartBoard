import React from 'react';
import { BUCKETS, type BucketKey } from './bucketLabels';
import { compareStudents } from './monitorUtils';
import { RosterRow } from './RosterParts';

export interface StudentNameRow {
  key: string;
  name: string;
  sortName?: string;
  bucket: BucketKey;
  absent?: boolean;
}

const STATUS_TONE: Record<BucketKey, string> = {
  notStarted: 'text-brand-gray-primary',
  inProgress: 'text-brand-blue-primary',
  done: 'text-emerald-700',
};

const bySortName = (a: StudentNameRow, b: StudentNameRow): number =>
  compareStudents(
    {
      name: a.name,
      sortName: a.sortName,
      status: 'joined',
      score: null,
      tabWarnings: 0,
    },
    {
      name: b.name,
      sortName: b.sortName,
      status: 'joined',
      score: null,
      tabWarnings: 0,
    },
    'last'
  );

export const StudentNamesList: React.FC<{
  rows: StudentNameRow[];
  labels?: Partial<Record<BucketKey, string>>;
}> = ({ rows, labels }) => {
  if (rows.length === 0) return null;
  const words = Object.fromEntries(
    BUCKETS.map(({ key, label }) => [key, labels?.[key] ?? label])
  ) as Record<BucketKey, string>;
  return (
    <div
      className="flex flex-col"
      style={{ gap: 'min(8px, 2cqmin)' }}
      role="group"
      aria-label="Students"
    >
      {[...rows].sort(bySortName).map((r) => (
        <RosterRow
          key={r.key}
          name={r.name}
          muted={r.bucket === 'notStarted'}
          wrapName
        >
          <span
            className={`font-sans font-medium ${r.absent ? 'text-brand-gray-primary' : STATUS_TONE[r.bucket]}`}
            style={{
              fontSize:
                'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {r.absent ? 'Absent' : words[r.bucket]}
          </span>
        </RosterRow>
      ))}
    </div>
  );
};

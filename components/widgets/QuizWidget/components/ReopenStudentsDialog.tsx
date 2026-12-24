import { Button } from '@/components/common/Button';
import React, { useMemo, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { tourAttr } from '@/config/tourAnchors';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { SearchField } from '@/components/common/SearchField';
import { Checkbox } from '@/components/common/Checkbox';

import { useServerNow } from '@/hooks/useServerNow';
import { combineDateAndTime } from '@/utils/localDate';
import { resumePassUntil } from '@/utils/perClassConversion';
import { StudentTimeRow } from './monitor/StudentTimeRow';
import { timeFields } from './monitor/studentTimeFormat';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { SectionLabel } from '@/components/common/SectionLabel';
export type ReopenStudentStatus =
  'not-started' | 'absent' | 'in-progress' | 'turned-in' | 'on-paper';

export interface ReopenStudentOption {
  key: string;
  name: string;
  className: string;
  status: ReopenStudentStatus;
}

interface ReopenStudentsDialogProps {
  isOpen: boolean;
  title: string;
  students: readonly ReopenStudentOption[];
  onClose: () => void;
  onConfirm: (keys: string[], until: number) => Promise<void>;
}

const STATUS_LABEL: Record<ReopenStudentStatus, string> = {
  'not-started': 'Not started',
  absent: 'Absent',
  'in-progress': 'In progress',
  'turned-in': 'Submitted',
  'on-paper': 'On paper',
};

const byName = (a: ReopenStudentOption, b: ReopenStudentOption) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export const ReopenStudentsDialog: React.FC<ReopenStudentsDialogProps> = ({
  isOpen,
  title,
  students,
  onClose,
  onConfirm,
}) => {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const now = useServerNow(30_000);
  const [closes, setCloses] = useState(() => timeFields(resumePassUntil(now)));
  const until = combineDateAndTime(closes.day, closes.time);
  const closed = until == null || until <= now;

  const needle = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const shown = students.filter(
      (s) =>
        !needle ||
        s.name.toLowerCase().includes(needle) ||
        s.className.toLowerCase().includes(needle)
    );
    return [
      {
        id: 'open',
        label: 'Missing',
        rows: shown
          .filter((s) => s.status !== 'turned-in' && s.status !== 'on-paper')
          .sort(byName),
      },
      {
        id: 'paper',
        label: 'On paper',
        rows: shown.filter((s) => s.status === 'on-paper').sort(byName),
      },
      {
        id: 'done',
        label: 'Submitted',
        rows: shown.filter((s) => s.status === 'turned-in').sort(byName),
      },
    ].filter((g) => g.rows.length > 0);
  }, [students, needle]);

  const toggle = (keys: readonly string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });

  const count = picked.size;
  const confirm = async () => {
    if (until == null) return;
    setBusy(true);
    try {
      await onConfirm([...picked], until);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      isOpen={isOpen}
      onClose={busy ? () => undefined : onClose}
      title={title}
      zIndex="z-modal-deep"
      maxWidth="max-w-lg"
      className="max-h-[85vh]"
      contentClassName="px-6 pb-2 flex flex-col min-h-0"
      footer={
        <div className="flex justify-center gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            {...tourAttr('quiz-reopen-students.cancel')}
            className="px-5 py-2 rounded-xl text-sm font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <Button
            type="button"
            onClick={() => void confirm()}
            disabled={count === 0 || closed || busy}
            {...tourAttr('quiz-reopen-students.confirm')}
            textCase="sentence"
            shape="xl"
          >
            {count === 0
              ? 'Reopen'
              : `Reopen for ${count} student${count === 1 ? '' : 's'}`}
          </Button>
        </div>
      }
    >
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Search students"
        anchor={tourAttr('quiz-reopen-students.search')}
        className="block shrink-0"
      />
      <div className="mt-3 flex-1 min-h-0 overflow-y-auto pb-4">
        {groups.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-500">
            No students match.
          </p>
        )}
        {groups.map((g) => {
          const keys = g.rows.map((r) => r.key);
          const all = keys.every((k) => picked.has(k));
          return (
            <section key={g.id} className="mt-2 first:mt-0">
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <SectionLabel as="h3" size="xs" tracking="wide" space="none">
                  {g.label} · {g.rows.length}
                </SectionLabel>
                <TextLinkButton
                  onClick={() => toggle(keys, !all)}
                  anchor={tourAttr('quiz-reopen-students.select-group')}
                  tone="brand"
                  underline
                >
                  {all ? 'Clear' : 'Select all'}
                </TextLinkButton>
              </div>
              <ul>
                {g.rows.map((s) => (
                  <li key={s.key}>
                    <label className="flex items-center gap-3 py-2 border-b border-slate-100 cursor-pointer">
                      <Checkbox
                        checked={picked.has(s.key)}
                        onChange={(checked) => toggle([s.key], checked)}
                      />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold text-slate-800 truncate">
                          {s.name}
                        </span>
                        {s.className && (
                          <span className="block text-xs text-slate-500 truncate">
                            {s.className}
                          </span>
                        )}
                      </span>
                      <span
                        className={`text-xs shrink-0 ${
                          s.status === 'absent'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {STATUS_LABEL[s.status]}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <div className="shrink-0 border-t border-slate-200 py-3">
        <StudentTimeRow
          label="Closes"
          value={closes}
          onChange={setCloses}
          dateAnchor={tourAttr('quiz-reopen-students.closes-date')}
          timeAnchor={tourAttr('quiz-reopen-students.closes-time')}
        />
        {closed && (
          <p
            role="alert"
            className="mt-2 text-sm font-semibold text-brand-red-primary"
          >
            Closes must be in the future.
          </p>
        )}
      </div>
    </Modal>
  );
};

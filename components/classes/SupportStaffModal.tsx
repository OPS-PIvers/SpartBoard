import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FirebaseError } from 'firebase/app';
import { Check, History, Pencil, Trash2, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { SearchField } from '@/components/common/SearchField';
import { StaffEmailInput } from '@/components/common/StaffEmailInput';
import { useAuth } from '@/context/useAuth';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import type { ClassRoster } from '@/types';
import {
  compareLastFirst,
  compareNameText,
  lastFirstOrUnnamed,
} from '@/utils/studentName';
import {
  addSupportStaff,
  listSupportStaff,
  listSupportStaffLog,
  removeSupportStaff,
  supportStaffStudentKey,
} from '@/utils/supportStaff/api';
import {
  listSupportStaffRequests,
  respondSupportStaffRequests,
} from '@/utils/supportStaff/adminApi';
import type {
  SupportStaffListEntry,
  SupportStaffLogRow,
  SupportStaffRequestRow,
} from '@/utils/supportStaff/contract';

interface SupportStaffModalProps {
  roster: ClassRoster;
  onClose: () => void;
}

/** One staff member's admin-added grants on this Class that wait on the teacher (S10). */
interface WaitingGroup {
  staffEmail: string;
  addedByEmail: string;
  grantIds: string[];
  studentIds: string[];
}

interface Row {
  key: string;
  name: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USER_ERRORS = new Set([
  'functions/invalid-argument',
  'functions/permission-denied',
  'functions/not-found',
  'functions/failed-precondition',
]);

/** Teacher's Support staff dialog for one ClassLink Class (S7, S11, S13, S22). */
export const SupportStaffModal: React.FC<SupportStaffModalProps> = ({
  roster,
  onClose,
}) => {
  const { t } = useTranslation();
  const { orgId, user } = useAuth();
  const myEmail = user?.email?.toLowerCase() ?? '';
  const { staff: directory, load: loadDirectory } = useStaffDirectory(orgId);
  // Same rule as the server: a ClassLink roster wins over a mock test class.
  const isTestClass =
    !(roster.origin === 'classlink' && roster.classlinkClassId) &&
    !!roster.testClassId;

  const [entries, setEntries] = useState<SupportStaffListEntry[] | null>(null);
  const [log, setLog] = useState<SupportStaffLogRow[] | null>(null);
  const [requests, setRequests] = useState<SupportStaffRequestRow[]>([]);
  // Notices shown on this open; dismissed on the server as soon as they load.
  const [newKeys, setNewKeys] = useState<Set<string>>(new Set());
  const [showLog, setShowLog] = useState(false);
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errorText = (err: unknown): string => {
    if (err instanceof FirebaseError && USER_ERRORS.has(err.code))
      return err.message;
    if (err instanceof FirebaseError && err.code === 'functions/unavailable')
      return t('supportStaff.classLinkDown', {
        defaultValue: 'ClassLink did not answer. Try again in a minute.',
      });
    return t('supportStaff.failed', {
      defaultValue: 'Something went wrong. Try again.',
    });
  };

  // Callable reads; reload bumps after each change.
  useEffect(() => {
    let live = true;
    loadDirectory();
    listSupportStaff(roster.id).then(
      (list) => {
        if (!live) return;
        setEntries(list);
        setLoadError(null);
      },
      (err: unknown) => {
        if (live) setLoadError(errorText(err));
      }
    );
    return () => {
      live = false;
    };
    // errorText only reads t; reload is the refetch trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster.id, reload, loadDirectory]);

  // S10: admin adds that wait on this teacher, and Notices they haven't seen.
  useEffect(() => {
    let live = true;
    listSupportStaffRequests().then(
      (all) => {
        if (!live) return;
        const mine = all.filter((r) => r.rosterId === roster.id);
        setRequests(mine.filter((r) => r.approval === 'pending'));
        const notices = mine.filter((r) => r.approval === 'approved');
        if (notices.length === 0) return;
        setNewKeys(
          (prev) =>
            new Set([
              ...prev,
              ...notices.map((r) => `${r.staffEmail}|${r.studentSourcedId}`),
            ])
        );
        void respondSupportStaffRequests({
          grantIds: notices.map((r) => r.grantId),
          decision: 'dismiss',
        }).catch(() => undefined);
      },
      () => {
        // The staff list still loads; an approval can be answered on the next open.
      }
    );
    return () => {
      live = false;
    };
  }, [roster.id, reload]);

  useEffect(() => {
    if (!showLog) return;
    let live = true;
    listSupportStaffLog(roster.id).then(
      (rows) => {
        if (live) setLog(rows);
      },
      (err: unknown) => {
        if (live) setLoadError(errorText(err));
      }
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster.id, showLog, reload]);

  const staffName = (e: string): string => {
    const name = directory.find((d) => d.email === e)?.name;
    return name ?? e;
  };

  const rows: Row[] = useMemo(
    () =>
      roster.students
        .slice()
        .sort(compareLastFirst)
        .map((s) => ({
          key: supportStaffStudentKey(s, isTestClass) ?? '',
          name: lastFirstOrUnnamed(s),
        }))
        .filter((r) => r.key !== ''),
    [roster.students, isTestClass]
  );
  const handMade = roster.students.length - rows.length;
  const nameOf = useMemo(() => {
    const m = new Map(rows.map((r) => [r.key, r.name]));
    return (key: string | null) =>
      (key ? m.get(key) : undefined) ??
      t('supportStaff.formerStudent', {
        defaultValue: 'A student no longer in this class',
      });
  }, [rows, t]);

  // Slice 5 adds approve and decline rows for pending admin adds; only approved grants list here.
  const listed = (entries ?? [])
    .map((e) => ({
      ...e,
      students: e.students.filter((s) => s.approval === 'approved'),
    }))
    .filter((e) => e.students.length > 0);
  const editingEntry = editing
    ? listed.find((e) => e.staffEmail === editing)
    : undefined;
  // Admin-added students can't be unticked here (S13).
  const lockedKeys = new Set(
    (editingEntry?.students ?? [])
      .filter((s) => s.route === 'admin')
      .map((s) => s.studentSourcedId)
  );

  const query = search.trim().toLowerCase();
  const shown = query
    ? rows.filter((r) => r.name.toLowerCase().includes(query))
    : rows;
  const allShownPicked =
    shown.length > 0 && shown.every((r) => picked.has(r.key));

  const toggle = (key: string) => {
    if (lockedKeys.has(key)) return;
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleAll = () => {
    setPicked((prev) => {
      const next = new Set(prev);
      for (const r of shown) {
        if (lockedKeys.has(r.key)) continue;
        if (allShownPicked) next.delete(r.key);
        else next.add(r.key);
      }
      return next;
    });
  };

  const startEdit = (entry: SupportStaffListEntry) => {
    setEditing(entry.staffEmail);
    setPicked(new Set(entry.students.map((s) => s.studentSourcedId)));
    setSearch('');
    setError(null);
  };
  const resetForm = () => {
    setEditing(null);
    setEmail('');
    setPicked(new Set());
    setSearch('');
    setError(null);
  };

  const staffEmail = (editing ?? email).trim().toLowerCase();
  const before = new Set(
    editingEntry?.students.map((s) => s.studentSourcedId) ?? []
  );
  const toAdd = [...picked].filter((k) => !before.has(k));
  const toRemove = [...before].filter(
    (k) => !picked.has(k) && !lockedKeys.has(k)
  );
  const canSave =
    !busy &&
    EMAIL.test(staffEmail) &&
    (editing ? toAdd.length + toRemove.length > 0 : picked.size > 0);

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      let skipped: string[] = [];
      if (toAdd.length > 0)
        ({ skipped } = await addSupportStaff({
          rosterId: roster.id,
          staffEmail,
          studentIds: toAdd,
        }));
      if (toRemove.length > 0)
        await removeSupportStaff({
          rosterId: roster.id,
          staffEmail,
          studentIds: toRemove,
        });
      resetForm();
      if (skipped.length > 0)
        setError(
          t('supportStaff.skipped', {
            defaultValue:
              'Skipped {{names}}. ClassLink no longer lists them in this class.',
            names: skipped.map(nameOf).sort(compareNameText).join('; '),
          })
        );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setReload((n) => n + 1);
    }
  };

  const remove = async (entry: SupportStaffListEntry) => {
    setBusy(true);
    setError(null);
    try {
      await removeSupportStaff({
        rosterId: roster.id,
        staffEmail: entry.staffEmail,
      });
      if (editing === entry.staffEmail) resetForm();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setReload((n) => n + 1);
    }
  };

  const waiting: WaitingGroup[] = useMemo(() => {
    const byStaff = new Map<string, WaitingGroup>();
    for (const r of requests) {
      const g = byStaff.get(r.staffEmail) ?? {
        staffEmail: r.staffEmail,
        addedByEmail: r.addedByEmail,
        grantIds: [],
        studentIds: [],
      };
      g.grantIds.push(r.grantId);
      g.studentIds.push(r.studentSourcedId);
      byStaff.set(r.staffEmail, g);
    }
    return [...byStaff.values()].sort((a, b) =>
      a.staffEmail.localeCompare(b.staffEmail)
    );
  }, [requests]);

  const answer = async (group: WaitingGroup, approve: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await respondSupportStaffRequests({
        grantIds: group.grantIds,
        decision: approve ? 'approve' : 'decline',
      });
      setReload((n) => n + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const taken = useMemo(
    () => new Set((entries ?? []).map((e) => e.staffEmail)),
    [entries]
  );

  const formatAt = (ms: number) =>
    new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  const logLine = (row: SupportStaffLogRow): string => {
    const vars = {
      actor:
        row.actorEmail === myEmail
          ? t('supportStaff.log.you', { defaultValue: 'You' })
          : staffName(row.actorEmail),
      staff: row.staffEmail ? staffName(row.staffEmail) : '',
      student: nameOf(row.studentSourcedId),
    };
    switch (row.action) {
      case 'grant-added':
        return t('supportStaff.log.added', {
          defaultValue: '{{actor}} added {{staff}} for {{student}}.',
          ...vars,
        });
      case 'grant-removed':
        return t('supportStaff.log.removed', {
          defaultValue: '{{actor}} removed {{staff}} from {{student}}.',
          ...vars,
        });
      case 'grant-approved':
        return t('supportStaff.log.approved', {
          defaultValue: '{{actor}} approved {{staff}} for {{student}}.',
          ...vars,
        });
      case 'grant-declined':
        if (row.actorEmail === row.staffEmail)
          return t('supportStaff.log.left', {
            defaultValue: '{{staff}} removed themselves from {{student}}.',
            ...vars,
          });
        return t('supportStaff.log.declined', {
          defaultValue: '{{actor}} declined {{staff}} for {{student}}.',
          ...vars,
        });
      case 'accommodations-changed':
        return t('supportStaff.log.accommodations', {
          defaultValue: '{{actor}} changed accommodations for {{student}}.',
          ...vars,
        });
      case 'student-version-saved':
        return t('supportStaff.log.versionSaved', {
          defaultValue: '{{actor}} saved a Student version for {{student}}.',
          ...vars,
        });
      case 'student-version-removed':
        return t('supportStaff.log.versionRemoved', {
          defaultValue: '{{actor}} removed a Student version for {{student}}.',
          ...vars,
        });
      default:
        return vars.actor;
    }
  };

  const labelCls =
    'block text-xxs font-bold text-slate-500 uppercase tracking-widest mb-1.5';
  const footer = (
    <div className="flex justify-center">
      <button
        type="button"
        onClick={onClose}
        {...tourAttr('support-staff.done')}
        className="px-6 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-xl transition-colors"
      >
        {t('common.done', { defaultValue: 'Done' })}
      </button>
    </div>
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('supportStaff.title', {
        defaultValue: 'Support staff for {{name}}',
        name: roster.name,
      })}
      maxWidth="max-w-2xl"
      footer={footer}
      fullBleedOnPhone
      contentClassName="px-6 pb-6 pt-1"
    >
      <p className="text-sm text-slate-600 mb-4">
        {t('supportStaff.intro', {
          defaultValue:
            'Support staff see work, results and accommodations only for the students you select.',
        })}
      </p>

      {waiting.length > 0 && (
        <section className="mb-5">
          <h3 className={labelCls}>
            {t('supportStaff.waiting', { defaultValue: 'Waiting for you' })}
          </h3>
          <ul className="divide-y divide-slate-100 border-y border-slate-100">
            {waiting.map((group, i) => {
              const rowKey = `row-${i + 1}`;
              const names = group.studentIds
                .map((id) => nameOf(id))
                .sort(compareNameText);
              return (
                <li
                  key={group.staffEmail}
                  className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5"
                >
                  <div className="flex-1 min-w-48">
                    <div className="text-sm font-bold text-slate-800 wrap-anywhere">
                      {staffName(group.staffEmail)}
                    </div>
                    {staffName(group.staffEmail) !== group.staffEmail && (
                      <div className="text-xs text-slate-500 wrap-anywhere">
                        {group.staffEmail}
                      </div>
                    )}
                    <div className="text-xs text-slate-600 mt-1">
                      {names.join('; ')}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {t('supportStaff.addedByAdmin', {
                        defaultValue: 'Added by {{admin}}.',
                        admin: staffName(group.addedByEmail),
                      })}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void answer(group, true)}
                      disabled={busy}
                      {...tourFieldAttr(
                        'support-staff.approve',
                        'support-staff',
                        rowKey
                      )}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-brand-blue-primary hover:bg-brand-blue-dark rounded-lg transition-colors disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('supportStaff.approve', { defaultValue: 'Approve' })}
                    </button>
                    <button
                      type="button"
                      onClick={() => void answer(group, false)}
                      disabled={busy}
                      {...tourFieldAttr(
                        'support-staff.decline',
                        'support-staff',
                        rowKey
                      )}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('supportStaff.decline', { defaultValue: 'Decline' })}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="mb-5">
        <h3 className={labelCls}>
          {t('supportStaff.onThisClass', { defaultValue: 'On this class' })}
        </h3>
        {loadError ? (
          <p role="alert" className="text-sm text-brand-red-primary">
            {loadError}
          </p>
        ) : entries === null ? (
          <p className="text-sm text-slate-400">
            {t('common.loading', { defaultValue: 'Loading…' })}
          </p>
        ) : listed.length === 0 ? (
          <p className="text-sm text-slate-400">
            {t('supportStaff.none', { defaultValue: 'No support staff yet.' })}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 border-y border-slate-100">
            {listed.map((entry, i) => {
              const rowKey = `row-${i + 1}`;
              const names = entry.students
                .map((s) => nameOf(s.studentSourcedId))
                .sort(compareNameText);
              const adminNames = entry.students
                .filter((s) => s.route === 'admin')
                .map((s) => nameOf(s.studentSourcedId))
                .sort(compareNameText);
              const teacherAdded = entry.students.some(
                (s) => s.route === 'teacher'
              );
              const isNew = entry.students.some((s) =>
                newKeys.has(`${entry.staffEmail}|${s.studentSourcedId}`)
              );
              return (
                <li
                  key={entry.staffEmail}
                  className={`flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5 ${
                    editing === entry.staffEmail
                      ? 'bg-brand-blue-lighter/30'
                      : ''
                  }`}
                >
                  <div className="flex-1 min-w-48">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-800 wrap-anywhere">
                      {staffName(entry.staffEmail)}
                      {isNew && (
                        <span className="shrink-0 px-1.5 py-0.5 text-xxs font-bold uppercase tracking-wider text-brand-blue-primary bg-brand-blue-lighter rounded-sm">
                          {t('supportStaff.new', { defaultValue: 'New' })}
                        </span>
                      )}
                    </div>
                    {staffName(entry.staffEmail) !== entry.staffEmail && (
                      <div className="text-xs text-slate-500 wrap-anywhere">
                        {entry.staffEmail}
                      </div>
                    )}
                    <div className="text-xs text-slate-600 mt-1">
                      {names.join('; ')}
                    </div>
                    {adminNames.length > 0 && (
                      <div className="text-xs text-slate-500 mt-0.5">
                        {t('supportStaff.adminAdded', {
                          defaultValue: 'Only an admin can remove {{names}}.',
                          names: adminNames.join('; '),
                        })}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(entry)}
                      disabled={busy}
                      {...tourFieldAttr(
                        'support-staff.edit',
                        'support-staff',
                        rowKey
                      )}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:text-brand-blue-primary hover:bg-brand-blue-lighter rounded-lg transition-colors disabled:opacity-50"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('supportStaff.editStudents', {
                        defaultValue: 'Edit students',
                      })}
                    </button>
                    {teacherAdded && (
                      <button
                        type="button"
                        onClick={() => void remove(entry)}
                        disabled={busy}
                        {...tourFieldAttr(
                          'support-staff.remove',
                          'support-staff',
                          rowKey
                        )}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-brand-red-primary hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('supportStaff.remove', { defaultValue: 'Remove' })}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mb-5">
        <h3 className={labelCls}>
          {editing
            ? t('supportStaff.editHeading', {
                defaultValue: 'Students for {{name}}',
                name: staffName(editing),
              })
            : t('supportStaff.addHeading', {
                defaultValue: 'Add support staff',
              })}
        </h3>
        {!editing && (
          <StaffEmailInput
            orgId={orgId}
            exclude={taken}
            value={email}
            onValueChange={setEmail}
            disabled={busy}
            aria-label={t('supportStaff.emailLabel', {
              defaultValue: 'Staff email',
            })}
            placeholder={t('supportStaff.emailPlaceholder', {
              defaultValue: 'Staff name or email',
            })}
            wrapperClassName="relative mb-2"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary focus:border-brand-blue-primary"
            {...tourAttr('support-staff.staff-email')}
          />
        )}
        <div className="border border-slate-200 rounded-xl">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder={t('supportStaff.searchStudents', {
                defaultValue: 'Search students',
              })}
              anchor={tourAttr('support-staff.search')}
              className="flex-1"
            />
            {shown.length > 0 && (
              <label className="flex items-center gap-1.5 text-xxs font-bold text-slate-500 whitespace-nowrap cursor-pointer">
                <input
                  type="checkbox"
                  checked={allShownPicked}
                  onChange={toggleAll}
                  {...tourAttr('support-staff.select-all')}
                  className="rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary"
                />
                {t('supportStaff.selectAll', { defaultValue: 'Select all' })}
              </label>
            )}
          </div>
          <div className="max-h-64 overflow-y-auto scroll-inset py-1 pb-2">
            {shown.map((r, i) => {
              const locked = lockedKeys.has(r.key);
              return (
                <label
                  key={r.key}
                  className={`flex items-center gap-2 px-3 py-1.5 ${
                    locked
                      ? 'opacity-60 cursor-not-allowed'
                      : 'cursor-pointer hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={picked.has(r.key)}
                    disabled={locked || busy}
                    onChange={() => toggle(r.key)}
                    {...tourFieldAttr(
                      'support-staff.student',
                      'support-staff',
                      `row-${i + 1}`
                    )}
                    className="rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary disabled:opacity-50"
                  />
                  <span className="text-sm text-slate-800">{r.name}</span>
                </label>
              );
            })}
            {shown.length === 0 && (
              <p className="px-3 py-2 text-sm text-slate-400">
                {t('supportStaff.noStudents', {
                  defaultValue: 'No students match.',
                })}
              </p>
            )}
          </div>
        </div>
        {handMade > 0 && (
          <p className="text-xs text-slate-500 mt-1.5">
            {t('supportStaff.handMade', {
              count: handMade,
              defaultValue:
                '{{count}} student was added by hand and is not in ClassLink. Support staff can’t be added for them.',
              defaultValue_other:
                '{{count}} students were added by hand and are not in ClassLink. Support staff can’t be added for them.',
            })}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-brand-red-primary mt-2">
            {error}
          </p>
        )}
        <div className="flex justify-center gap-2 mt-3">
          {editing && (
            <button
              type="button"
              onClick={resetForm}
              disabled={busy}
              {...tourAttr('support-staff.cancel-edit')}
              className="px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
            >
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </button>
          )}
          <button
            type="button"
            onClick={() => void save()}
            disabled={!canSave}
            {...tourAttr('support-staff.save')}
            className="px-5 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {editing
              ? t('supportStaff.saveStudents', { defaultValue: 'Save' })
              : t('supportStaff.add', { defaultValue: 'Add' })}
          </button>
        </div>
      </section>

      <section>
        <button
          type="button"
          onClick={() => setShowLog((v) => !v)}
          aria-expanded={showLog}
          {...tourAttr('support-staff.history')}
          className="flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-brand-blue-primary"
        >
          <History className="w-3.5 h-3.5" aria-hidden="true" />
          {showLog
            ? t('supportStaff.hideHistory', { defaultValue: 'Hide history' })
            : t('supportStaff.showHistory', { defaultValue: 'Show history' })}
        </button>
        {showLog && (
          <div className="mt-2">
            {log === null ? (
              <p className="text-sm text-slate-400">
                {t('common.loading', { defaultValue: 'Loading…' })}
              </p>
            ) : log.length === 0 ? (
              <p className="text-sm text-slate-400">
                {t('supportStaff.noHistory', {
                  defaultValue: 'No changes yet this school year.',
                })}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 border-y border-slate-100 max-h-56 overflow-y-auto scroll-inset pb-1">
                {log.map((row) => (
                  <li key={row.id} className="flex gap-3 py-1.5 text-xs">
                    <span className="shrink-0 w-28 text-slate-500">
                      {formatAt(row.at)}
                    </span>
                    <span className="flex-1 text-slate-700">
                      {logLine(row)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </Modal>
  );
};

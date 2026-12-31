import { Button } from '@/components/common/Button';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collection, getDocs } from 'firebase/firestore';
import { Download, RefreshCw, AlertCircle } from 'lucide-react';
import {
  ClassLinkClass,
  ClassRoster,
  ClassRosterMeta,
  RosterBellPeriod,
  Student,
} from '@/types';
import { Modal } from '@/components/common/Modal';
import { db } from '@/config/firebase';
import { classLinkService } from '@/utils/classlinkService';
import { canReadTestClasses } from '@/utils/testClassAccess';
import { withTestSuffix } from '@/utils/testClassSuffix';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { mergeClassLinkStudents } from './mergeClassLinkStudents';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useTeacherBellPeriodOptions } from '@/hooks/useTeacherBellPeriods';
import { matchBellPeriod } from '@/utils/bellSchedule';
import { backfillRosters, readClassPeriods } from './classLinkPeriods';
import { buildCleanClassNames } from './classLinkClassName';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';
import { PageSkeleton } from '@/components/common/PageSkeleton';

const TEST_PREFIX = 'test:';

const buildClassLinkRosterMeta = (
  cls: ClassLinkClass,
  orgId: string | null | undefined,
  bellPeriod?: RosterBellPeriod | null
): Partial<ClassRosterMeta> | null => {
  if (cls.sourcedId.startsWith(TEST_PREFIX)) {
    return { testClassId: cls.sourcedId.slice(TEST_PREFIX.length) };
  }
  const meta: Partial<ClassRosterMeta> = {
    origin: 'classlink',
    classlinkClassId: cls.sourcedId,
    classlinkSyncedAt: Date.now(),
  };
  if (cls.classCode) meta.classlinkClassCode = cls.classCode;
  if (cls.subject) meta.classlinkSubject = cls.subject;
  if (orgId) meta.classlinkOrgId = orgId;
  const periods = readClassPeriods(cls);
  if (periods.length > 0) meta.classlinkPeriods = periods;
  if (bellPeriod) meta.bellPeriod = bellPeriod;
  return meta;
};

const materializeTestClassStudents = (emails: string[]): Student[] =>
  emails.map((email, i) => ({
    id: crypto.randomUUID(),
    firstName: email.split('@')[0] || email,
    lastName: '',
    pin: String(i + 1).padStart(2, '0'),
    email,
  }));

export type ClassLinkDialogMode =
  { kind: 'new' } | { kind: 'merge'; rosterId: string; rosterName: string };

interface ClassLinkImportDialogProps {
  isOpen: boolean;
  mode: ClassLinkDialogMode;
  onClose: () => void;
}

export const ClassLinkImportDialog: React.FC<ClassLinkImportDialogProps> = ({
  isOpen,
  mode,
  onClose,
}) => {
  const { t } = useTranslation();
  const { rosters, addRoster, updateRoster, addToast } = useDashboard();
  const { orgId, roleId } = useAuth();
  const bellOptions = useTeacherBellPeriodOptions();
  const backfillRef = useRef({ rosters, updateRoster, bellOptions });
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  backfillRef.current = { rosters, updateRoster, bellOptions };

  const canReadTestClassesForOrg = useMemo(
    () => canReadTestClasses(orgId, roleId),
    [orgId, roleId]
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [classes, setClasses] = useState<ClassLinkClass[]>([]);
  const [studentsByClass, setStudentsByClass] = useState<
    Record<string, import('@/types').ClassLinkStudent[]>
  >({});
  const [testEmailsByClass, setTestEmailsByClass] = useState<
    Record<string, string[]>
  >({});
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets state before the ClassLink fetch
    setLoading(true);
    setError(null);
    setClasses([]);
    setStudentsByClass({});
    setTestEmailsByClass({});
    void (async () => {
      const testPromise =
        canReadTestClassesForOrg && orgId
          ? getDocs(collection(db, 'organizations', orgId, 'testClasses'))
              .then((snap) => {
                const extraClasses: ClassLinkClass[] = [];
                const extraEmails: Record<string, string[]> = {};
                for (const d of snap.docs) {
                  const data = d.data() as {
                    title?: string;
                    subject?: string;
                    memberEmails?: unknown;
                  };
                  const emails = Array.isArray(data.memberEmails)
                    ? data.memberEmails.filter(
                        (e): e is string => typeof e === 'string'
                      )
                    : [];
                  const key = `${TEST_PREFIX}${d.id}`;
                  extraClasses.push({
                    sourcedId: key,
                    title: withTestSuffix(data.title ?? d.id),
                    subject: data.subject,
                  });
                  extraEmails[key] = emails;
                }
                return { extraClasses, extraEmails };
              })
              .catch((err) => {
                if (import.meta.env.DEV) {
                  console.warn(
                    '[ClassLinkImportDialog] testClasses fetch failed:',
                    err
                  );
                }
                return {
                  extraClasses: [] as ClassLinkClass[],
                  extraEmails: {},
                };
              })
          : Promise.resolve({
              extraClasses: [] as ClassLinkClass[],
              extraEmails: {},
            });

      try {
        const [rosterResult, testResult] = await Promise.all([
          classLinkService.getRosters(true).then(
            (d) => ({ ok: true as const, d }),
            (err: unknown) => ({ ok: false as const, err })
          ),
          testPromise,
        ]);
        if (cancelled) return;
        if (!rosterResult.ok && testResult.extraClasses.length === 0) {
          throw rosterResult.err;
        }
        if (!rosterResult.ok) {
          console.error('Failed to fetch from ClassLink', rosterResult.err);
        }
        const data = rosterResult.ok
          ? rosterResult.d
          : { classes: [], studentsByClass: {} };
        const combinedClasses = [
          ...data.classes,
          ...testResult.extraClasses,
        ].sort((a, b) => a.title.localeCompare(b.title));
        setClasses(combinedClasses);
        setStudentsByClass(data.studentsByClass);
        setTestEmailsByClass(testResult.extraEmails);
        void backfillRosters(data.classes, backfillRef.current);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to fetch from ClassLink', err);
        setError(
          t('toasts.classLink.fetchFailed', {
            defaultValue: 'Failed to fetch from ClassLink. Check console.',
          })
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, t, canReadTestClassesForOrg, orgId]);

  const cleanedNames = useMemo(() => buildCleanClassNames(classes), [classes]);

  const handleImportNew = async (cls: ClassLinkClass) => {
    setPendingId(cls.sourcedId);
    try {
      const isTestClass = cls.sourcedId.startsWith(TEST_PREFIX);
      const students: Student[] = isTestClass
        ? materializeTestClassStudents(testEmailsByClass[cls.sourcedId] ?? [])
        : (studentsByClass[cls.sourcedId] ?? []).map((s) => ({
            id: crypto.randomUUID(),
            firstName: s.givenName,
            lastName: s.familyName,
            pin: '',
            classLinkSourcedId: s.sourcedId,
            ...(s.email ? { email: s.email } : {}),
          }));
      const subjectPrefix = cls.subject ? `${cls.subject} - ` : '';
      const codeSuffix = cls.classCode ? ` (${cls.classCode})` : '';
      const displayName =
        cleanedNames.get(cls.sourcedId) ??
        `${subjectPrefix}${cls.title}${codeSuffix}`;
      const rosterMeta = buildClassLinkRosterMeta(
        cls,
        orgId,
        matchBellPeriod(readClassPeriods(cls), bellOptions)
      );
      await addRoster(displayName, students, rosterMeta ?? undefined);
      addToast(
        t('toasts.classLink.imported', {
          defaultValue: 'Imported {{name}}',
          name: cleanedNames.get(cls.sourcedId) ?? cls.title,
        }),
        'success'
      );
      onClose();
    } catch (err) {
      console.error(err);
      addToast(
        t('toasts.classLink.importFailed', {
          defaultValue: 'Failed to import {{name}}',
          name: cls.title,
        }),
        'error'
      );
    } finally {
      setPendingId(null);
    }
  };

  const handleMergeInto = async (cls: ClassLinkClass) => {
    if (mode.kind !== 'merge') return;
    setPendingId(cls.sourcedId);
    try {
      const target: ClassRoster | undefined = rosters.find(
        (r) => r.id === mode.rosterId
      );
      if (!target) {
        addToast(
          t('toasts.classLink.targetMissing', {
            defaultValue: 'Target class no longer exists',
          }),
          'error'
        );
        onClose();
        return;
      }
      const result = mergeClassLinkStudents(
        target.students,
        studentsByClass[cls.sourcedId] ?? [],
        {
          removeDeparted: target.classlinkClassId === cls.sourcedId,
        }
      );
      const rosterMeta = buildClassLinkRosterMeta(
        cls,
        orgId,
        target.bellPeriod
          ? null
          : matchBellPeriod(readClassPeriods(cls), bellOptions)
      );
      await updateRoster(mode.rosterId, {
        students: result.students,
        ...(rosterMeta ?? {}),
      });
      if (result.addedCount === 0 && result.matchedCount === 0) {
        addToast(
          t('toasts.classLink.noStudents', {
            defaultValue: 'No students found in {{name}}',
            name: cls.title,
          }),
          'info'
        );
      } else if (result.addedCount === 0) {
        addToast(
          t('toasts.classLink.allAlreadyPresent', {
            count: result.matchedCount,
            defaultValue: 'All {{count}} students already in {{name}}',
            name: target.name,
          }),
          'info'
        );
      } else {
        addToast(
          t('toasts.classLink.addedStudents', {
            count: result.addedCount,
            defaultValue: 'Added {{count}} student to {{name}}',
            defaultValue_other: 'Added {{count}} students to {{name}}',
            name: target.name,
          }),
          'success'
        );
      }
      if (result.removedCount > 0) {
        addToast(
          t('toasts.classLink.removedStudents', {
            count: result.removedCount,
            defaultValue: 'Removed {{count}} student no longer in ClassLink',
            defaultValue_other:
              'Removed {{count}} students no longer in ClassLink',
          }),
          'success'
        );
      }
      if (result.removalSkipped) {
        addToast(
          t('toasts.classLink.removalSkipped', {
            name: target.name,
            defaultValue:
              'Over half of {{name}} is missing from ClassLink, so no one was removed.',
          }),
          'warning'
        );
      }
      onClose();
    } catch (err) {
      console.error(err);
      addToast(
        t('toasts.classLink.syncFailed', {
          defaultValue: 'Failed to sync {{name}}',
          name: cls.title,
        }),
        'error'
      );
    } finally {
      setPendingId(null);
    }
  };

  const title =
    mode.kind === 'new'
      ? t('sidebar.classes.classLinkImportTitle', {
          defaultValue: 'Import from ClassLink',
        })
      : t('sidebar.classes.classLinkMergeTitle', {
          defaultValue: 'Sync "{{name}}" with ClassLink',
          name: mode.rosterName,
        });
  const subtitle =
    mode.kind === 'new'
      ? t('sidebar.classes.classLinkImportSubtitle', {
          defaultValue: 'Pick a class to import as a new roster.',
        })
      : t('sidebar.classes.classLinkMergeSubtitle', {
          defaultValue:
            'Pick the ClassLink class to sync with. Students who left it are removed. Students you added yourself stay.',
        });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="max-w-lg"
      title={title}
      contentClassName="px-6 pb-6"
    >
      <p className="text-xs text-slate-500 mb-4">{subtitle}</p>

      <div className="h-[60vh] overflow-y-auto">
        {loading && (
          <div className="flex h-full flex-col gap-3 overflow-hidden text-slate-400">
            <SectionLabel as="p" tone="inherit" space="none">
              {t('sidebar.classes.classLinkConnecting', {
                defaultValue: 'Connecting to ClassLink…',
              })}
            </SectionLabel>
            <PageSkeleton
              layout="list"
              padded={false}
              toolbar={false}
              label={t('sidebar.classes.classLinkConnecting', {
                defaultValue: 'Connecting to ClassLink…',
              })}
            />
          </div>
        )}

        {error && !loading && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {!loading && !error && classes.length === 0 && (
          <div className="py-10 text-center text-slate-500 text-sm italic">
            {t('sidebar.classes.classLinkNoClasses', {
              defaultValue: 'No classes found in ClassLink.',
            })}
          </div>
        )}

        {!loading && !error && classes.length > 0 && (
          <ul className="h-full overflow-y-auto scroll-bleed pb-2">
            {classes
              // Test classes don't carry ClassLinkStudent records (no sourcedIds
              // or full names), so `mergeClassLinkStudents` can't diff them
              // against an existing roster. Hide them in merge mode.
              .filter(
                (cls) =>
                  !(
                    mode.kind === 'merge' &&
                    cls.sourcedId.startsWith(TEST_PREFIX)
                  )
              )
              .map((cls, i) => {
                const isTestClass = cls.sourcedId.startsWith(TEST_PREFIX);
                const count = isTestClass
                  ? (testEmailsByClass[cls.sourcedId]?.length ?? 0)
                  : (studentsByClass[cls.sourcedId]?.length ?? 0);
                const isPending = pendingId === cls.sourcedId;
                return (
                  <li
                    key={cls.sourcedId}
                    {...tourFieldAttr(
                      'classlink-import.class-row',
                      'classlink-import',
                      `row-${i + 1}`
                    )}
                    className="flex items-center justify-between gap-3 py-3 border-b border-slate-200 first:border-t"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-1.5 min-w-0">
                        <div className="text-sm font-bold text-slate-800 break-words min-w-0">
                          {cleanedNames.get(cls.sourcedId) ?? cls.title}
                        </div>
                        {isTestClass && (
                          <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-amber-100 text-amber-700 border border-amber-200">
                            {t('sidebar.classes.testBadge', {
                              defaultValue: 'TEST',
                            })}
                          </span>
                        )}
                      </div>
                      {cleanedNames.has(cls.sourcedId) && (
                        <div className="text-xs text-slate-500 break-words">
                          {cls.title}
                        </div>
                      )}
                      <SectionLabel
                        as="div"
                        weight="semibold"
                        tone="faint"
                        space="none"
                        className="mt-0.5"
                      >
                        {t('sidebar.classes.studentCount', {
                          count,
                          defaultValue: '{{count}} Student',
                          defaultValue_other: '{{count}} Students',
                        })}
                        {cls.classCode ? ` · ${cls.classCode}` : ''}
                      </SectionLabel>
                    </div>
                    <Button
                      onClick={() =>
                        mode.kind === 'new'
                          ? void handleImportNew(cls)
                          : void handleMergeInto(cls)
                      }
                      disabled={isPending}
                      {...tourFieldAttr(
                        'classlink-import.import',
                        'classlink-import',
                        `row-${i + 1}`
                      )}
                      type="button"
                      size="sm"
                      shape="xl"
                      className="shrink-0"
                    >
                      {isPending ? (
                        <Spinner size="xxs" />
                      ) : mode.kind === 'new' ? (
                        <Download className="w-3 h-3" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      {mode.kind === 'new'
                        ? t('sidebar.classes.classLinkImport', {
                            defaultValue: 'Import',
                          })
                        : t('sidebar.classes.classLinkMerge', {
                            defaultValue: 'Merge',
                          })}
                    </Button>
                  </li>
                );
              })}
          </ul>
        )}
      </div>
    </Modal>
  );
};

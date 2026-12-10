import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { httpsCallable } from 'firebase/functions';
import { ChevronDown, GraduationCap, Plus, Trash2 } from 'lucide-react';
import { functions } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import type { RosterGroup, Student, StudentOverride } from '@/types';
import { isDevProject } from './DevSyncFromProdButton';

type DemoClass = {
  slug: string;
  title: string;
  students: { firstName: string; lastName: string; email: string }[];
  teams?: { name: string; emails: string[] }[];
  accommodations?: Record<string, StudentOverride>;
};
type DemoRequest = { action: 'prepare' | 'seed' | 'remove' };
type DemoResponse = {
  classes?: DemoClass[];
  assignments?: number;
  rosterIds?: string[];
};

const callDemo = (action: DemoRequest['action']) =>
  httpsCallable<DemoRequest, DemoResponse>(functions, 'gradebookDemoV1', {
    timeout: 540_000,
  })({ action }).then((r) => r.data);

/** Student teams and accommodations for a demo class, keyed by this roster's student ids. */
function rosterExtras(
  cls: DemoClass,
  students: readonly Pick<Student, 'id' | 'email'>[]
): {
  groups: RosterGroup[];
  defaultOverridesByStudentId: Record<string, StudentOverride>;
} {
  const idByEmail = new Map(
    students.flatMap((s) => (s.email ? [[s.email.toLowerCase(), s.id]] : []))
  );
  const ids = (emails: readonly string[]) =>
    emails.flatMap((e) => idByEmail.get(e) ?? []);
  return {
    groups: (cls.teams ?? []).map((t) => ({
      id: `${cls.slug}-${t.name.toLowerCase().replace(/\W+/g, '-')}`,
      name: t.name,
      studentIds: ids(t.emails),
      inGroupMaker: true,
    })),
    defaultOverridesByStudentId: Object.fromEntries(
      Object.entries(cls.accommodations ?? {}).flatMap(([email, o]) => {
        const id = idByEmail.get(email);
        return id ? [[id, o]] : [];
      })
    ),
  };
}

type Action = 'seed' | 'remove';

/** Dev-only sample classes, assignments and marks, shared by the Gradebook and Analysis pages. */
function useSampleData() {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const { rosters, addRoster, updateRoster, deleteRoster, addToast } =
    useDashboard();
  const [busy, setBusy] = useState<Action | null>(null);

  const run = async (action: Action) => {
    setBusy(action);
    try {
      if (action === 'seed') {
        const { classes = [] } = await callDemo('prepare');
        for (const cls of classes) {
          const existing = rosters.find((r) => r.testClassId === cls.slug);
          if (existing) {
            // Classes added before teams and accommodations were part of the sample get them now.
            const fresh =
              !existing.groups?.length &&
              !Object.keys(existing.defaultOverridesByStudentId ?? {}).length;
            if (fresh && existing.students.length > 0)
              await updateRoster(
                existing.id,
                rosterExtras(cls, existing.students)
              );
            continue;
          }
          const students: Student[] = cls.students.map((s, i) => ({
            id: crypto.randomUUID(),
            firstName: s.firstName,
            lastName: s.lastName,
            pin: String(i + 1).padStart(2, '0'),
            email: s.email,
          }));
          await addRoster(
            cls.title,
            students,
            { testClassId: cls.slug },
            rosterExtras(cls, students)
          );
        }
        await callDemo('seed');
        addToast(
          t('sidebar.sampleData.added', { defaultValue: 'Sample data added.' }),
          'success'
        );
      } else {
        const { rosterIds = [] } = await callDemo('remove');
        for (const id of rosterIds) await deleteRoster(id);
        addToast(
          t('sidebar.sampleData.removed', {
            defaultValue: 'Sample data removed.',
          }),
          'success'
        );
      }
    } catch (err) {
      console.error('[SampleData] failed', err);
      addToast(
        t('sidebar.sampleData.failed', {
          defaultValue: 'Sample data failed. Check the console.',
        }),
        'error'
      );
    } finally {
      setBusy(null);
    }
  };

  return {
    available: isDevProject && isAdmin === true,
    busy,
    run,
  };
}

/** Dev site, admins only: adds or removes the sample data. `page` fits a page toolbar; `footer` fits the sidebar footer. */
export const DevSampleDataButton: React.FC<{
  variant?: 'footer' | 'page';
}> = ({ variant = 'footer' }) => {
  const { t } = useTranslation();
  const { available, busy, run } = useSampleData();
  const [confirming, setConfirming] = useState(false);

  if (!available) return null;

  const label =
    busy === 'seed'
      ? t('sidebar.sampleData.adding', { defaultValue: 'Adding…' })
      : busy === 'remove'
        ? t('sidebar.sampleData.removing', { defaultValue: 'Removing…' })
        : t('sidebar.sampleData.button', { defaultValue: 'Sample data' });
  const choices: { action: Action | null; label: string }[] = [
    {
      action: 'seed',
      label: t('sidebar.sampleData.add', { defaultValue: 'Add' }),
    },
    {
      action: 'remove',
      label: t('sidebar.sampleData.remove', { defaultValue: 'Remove' }),
    },
    { action: null, label: t('common.cancel', { defaultValue: 'Cancel' }) },
  ];
  const pick = (action: Action | null) => {
    setConfirming(false);
    if (action) void run(action);
  };

  if (variant === 'page') {
    return (
      // no-tour-anchor: dev-site only tool
      <OverflowMenu
        ariaLabel={t('sidebar.sampleData.button', {
          defaultValue: 'Sample data',
        })}
        triggerContent={
          <span className="inline-flex items-center gap-1.5">
            <GraduationCap className="h-3.5 w-3.5" aria-hidden />
            {label}
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden />
          </span>
        }
        triggerClassName="rounded-lg px-2 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 hover:text-slate-800"
        items={[
          {
            label: t('sidebar.sampleData.addMenu', {
              defaultValue: 'Add sample data',
            }),
            icon: Plus,
            disabled: busy !== null,
            onClick: () => void run('seed'),
          },
          {
            label: t('sidebar.sampleData.removeMenu', {
              defaultValue: 'Remove sample data',
            }),
            icon: Trash2,
            destructive: true,
            disabled: busy !== null,
            onClick: () => void run('remove'),
          },
        ]}
      />
    );
  }

  if (confirming) {
    return (
      <div className="flex items-center gap-2">
        {choices.map((c) => (
          <TextLinkButton
            key={c.label}
            anchor={undefined} // no-tour-anchor: dev-site only tool
            size="xxs"
            underline
            tone={c.action === null ? 'quiet' : 'brand'}
            className={c.action === 'remove' ? 'text-brand-red-primary' : ''}
            onClick={() => pick(c.action)}
          >
            {c.label}
          </TextLinkButton>
        ))}
      </div>
    );
  }

  return (
    <TextLinkButton
      anchor={undefined} // no-tour-anchor: dev-site only tool
      size="xxs"
      tone="brand"
      underline
      icon={GraduationCap}
      disabled={busy !== null}
      onClick={() => setConfirming(true)}
    >
      {label}
    </TextLinkButton>
  );
};

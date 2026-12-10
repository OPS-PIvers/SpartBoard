import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  GraduationCap,
  PencilLine,
  Plus,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { isDevProject } from './DevSyncFromProdButton';
import {
  SampleDataRunner,
  type SampleJob,
  type SampleJobResult,
} from './sampleData/SampleDataRunner';

type Action = SampleJob;

/** Dev-only sample classes, assignments and student work, shared by the Gradebook and Analysis pages. */
function useSampleData() {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const { addToast } = useDashboard();
  const [busy, setBusy] = useState<Action | null>(null);

  const done = (result: SampleJobResult | Error) => {
    setBusy(null);
    if (result instanceof Error) {
      const busyElsewhere =
        (result as { code?: unknown }).code === 'functions/already-exists';
      addToast(
        busyElsewhere
          ? t('sidebar.sampleData.alreadyRunning', {
              defaultValue: 'Sample data is already being added.',
            })
          : t('sidebar.sampleData.failed', {
              defaultValue: 'Sample data failed. Check the console.',
            }),
        'error'
      );
      return;
    }
    if (result.job === 'seed')
      addToast(
        t('sidebar.sampleData.added', { defaultValue: 'Sample data added.' }),
        'success'
      );
    else if (result.job === 'remove')
      addToast(
        t('sidebar.sampleData.removed', {
          defaultValue: 'Sample data removed.',
        }),
        'success'
      );
    else
      addToast(
        result.filled
          ? t('sidebar.sampleData.filled', {
              count: result.filled,
              defaultValue: 'Student work added to {{count}} assignment.',
              defaultValue_other:
                'Student work added to {{count}} assignments.',
            })
          : t('sidebar.sampleData.nothingToFill', {
              defaultValue: 'No open assignments need student work.',
            }),
        'success'
      );
  };

  return {
    available: isDevProject && isAdmin === true,
    busy,
    run: (action: Action) => setBusy(action),
    runner: busy ? <SampleDataRunner job={busy} onDone={done} /> : null,
  };
}

/** Dev site, admins only: adds or removes the sample data. `page` fits a page toolbar; `footer` fits the sidebar footer. */
export const DevSampleDataButton: React.FC<{
  variant?: 'footer' | 'page';
}> = ({ variant = 'footer' }) => {
  const { t } = useTranslation();
  const { available, busy, run, runner } = useSampleData();
  const [confirming, setConfirming] = useState(false);

  // The runner stays mounted while a job runs, even if `available` blinks during an auth refresh.
  if (!available && !runner) return null;

  const label =
    busy === 'seed'
      ? t('sidebar.sampleData.adding', { defaultValue: 'Adding…' })
      : busy === 'remove'
        ? t('sidebar.sampleData.removing', { defaultValue: 'Removing…' })
        : busy === 'fill'
          ? t('sidebar.sampleData.filling', { defaultValue: 'Filling in…' })
          : t('sidebar.sampleData.button', { defaultValue: 'Sample data' });
  const choices: { action: Action | null; label: string }[] = [
    {
      action: 'seed',
      label: t('sidebar.sampleData.add', { defaultValue: 'Add' }),
    },
    {
      action: 'fill',
      label: t('sidebar.sampleData.fill', { defaultValue: 'Fill in work' }),
    },
    {
      action: 'remove',
      label: t('sidebar.sampleData.remove', { defaultValue: 'Remove' }),
    },
    { action: null, label: t('common.cancel', { defaultValue: 'Cancel' }) },
  ];
  const pick = (action: Action | null) => {
    setConfirming(false);
    if (action) run(action);
  };

  // The runner keeps one place in the tree, so switching views never restarts a job.
  const body =
    variant === 'page' ? (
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
            onClick: () => run('seed'),
          },
          {
            label: t('sidebar.sampleData.fillMenu', {
              defaultValue: 'Fill in student work',
            }),
            icon: PencilLine,
            disabled: busy !== null,
            onClick: () => run('fill'),
          },
          {
            label: t('sidebar.sampleData.removeMenu', {
              defaultValue: 'Remove sample data',
            }),
            icon: Trash2,
            destructive: true,
            disabled: busy !== null,
            onClick: () => run('remove'),
          },
        ]}
      />
    ) : confirming ? (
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
    ) : (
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

  return (
    <>
      {runner}
      {available ? body : null}
    </>
  );
};

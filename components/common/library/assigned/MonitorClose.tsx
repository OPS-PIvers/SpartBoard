import React, { useMemo, useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { MonitorCloseContext } from './monitorCloseContext';
import { RunMakeUp, type RunMakeUpProps } from './RunMakeUp';

export const MonitorClose: React.FC<
  Pick<RunMakeUpProps, 'kind' | 'title' | 'accent' | 'collections'> & {
    run: RunMakeUpProps['run'] | null | undefined;
    lifecycle: RunMakeUpProps['lifecycle'] | null | undefined;
    onClosed: () => void;
    children: React.ReactNode;
  }
> = ({ run, lifecycle, onClosed, children, ...makeUp }) => {
  const { canAccessFeature } = useAuth();
  const { rosters } = useDashboard();
  const outward = useViewAsOutward();
  const [closing, setClosing] = useState<string | null>(null);
  const classes = Object.keys(run?.periodAccess ?? {}).length;
  const onlyClass = classes === 1;
  const on =
    !!run &&
    !!lifecycle &&
    !outward.locked &&
    canAccessFeature('assignment-page') &&
    classes > 0;
  const value = useMemo(
    () => (on ? { close: setClosing, onlyClass } : null),
    [on, onlyClass]
  );
  return (
    <MonitorCloseContext.Provider value={value}>
      {children}
      {on && closing != null && (
        <RunMakeUp
          {...makeUp}
          run={run}
          lifecycle={lifecycle}
          rosters={rosters}
          classKey={onlyClass ? null : closing}
          onDone={(closed) => {
            setClosing(null);
            if (!closed) return;
            outward.audit('Close class', VIEW_AS_WRITES.end);
            onClosed();
          }}
        />
      )}
    </MonitorCloseContext.Provider>
  );
};

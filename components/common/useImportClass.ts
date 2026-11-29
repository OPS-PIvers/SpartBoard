import { useContext, useState } from 'react';
import { useDashboard } from '@/context/useDashboard';
import { AuthContext } from '@/context/AuthContextValue';
import { startingRosterId } from '@/components/common/useWidgetRoster';

/** The class an import-only action reads (S5): picked here, else the board's class. */
export function useImportClass(preferredRosterId: string | null = null) {
  const { rosters, activeRosterId, activeDashboard } = useDashboard();
  const perWidget =
    useContext(AuthContext)?.canAccessFeature('per-widget-class') ?? false;
  const [picked, setPicked] = useState<string | null>(null);
  const known = (id: string | null) =>
    !!id && rosters.some((roster) => roster.id === id);
  const rosterId = known(picked)
    ? picked
    : known(preferredRosterId)
      ? preferredRosterId
      : startingRosterId(
          rosters,
          activeDashboard?.defaultRosterId,
          activeRosterId
        );
  return {
    perWidget,
    rosterId,
    roster: rosters.find((roster) => roster.id === rosterId) ?? null,
    setRosterId: setPicked,
  };
}

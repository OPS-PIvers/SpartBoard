import { useState } from 'react';
import { useDashboard } from '@/context/useDashboard';
import { startingRosterId } from '@/components/common/useWidgetRoster';

/** The class an import-only action reads (S5): picked here, else the board's class. */
export function useImportClass(preferredRosterId: string | null = null) {
  const { rosters, activeDashboard } = useDashboard();
  const [picked, setPicked] = useState<string | null>(null);
  const known = (id: string | null) =>
    !!id && rosters.some((roster) => roster.id === id);
  const rosterId = known(picked)
    ? picked
    : known(preferredRosterId)
      ? preferredRosterId
      : startingRosterId(rosters, activeDashboard?.defaultRosterId);
  return {
    rosterId,
    roster: rosters.find((roster) => roster.id === rosterId) ?? null,
    setRosterId: setPicked,
  };
}

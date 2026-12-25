import type { TeamPageProps } from '@/components/plc/teams/types';
import { HubPinnedHero } from '@/components/plc/teams/heroes/HubPinnedHero';
import { DepartmentHubView } from './DepartmentHubView';
import { useDepartmentHubData } from './useDepartmentHubData';

export default function DepartmentHubPage({
  plc,
  layout,
  isLead,
  onNavigate,
}: TeamPageProps) {
  const { view, modals } = useDepartmentHubData(plc, layout, isLead);
  const ref = layout.hero.mode === 'pinned' ? layout.hero.ref : undefined;
  const pinnedKind =
    ref && ref.kind !== 'doc' && ref.kind !== 'note' ? ref.kind : null;
  return (
    <>
      <DepartmentHubView
        {...view}
        pinnedHero={
          pinnedKind ? (
            <HubPinnedHero
              kind={pinnedKind}
              plc={plc}
              layout={layout}
              isLead={isLead}
              onChangeHero={view.onChangeHero}
              onNavigate={onNavigate}
            />
          ) : undefined
        }
      />
      {modals}
    </>
  );
}

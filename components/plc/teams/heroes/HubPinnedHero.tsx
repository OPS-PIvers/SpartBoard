import React from 'react';
import { useTranslation } from 'react-i18next';
import { Section } from '@/components/plc/redesignMockup/ui';
import { teamHeroKindLabel } from '@/components/plc/teams/teamLabels';
import type { TeamHeroRef } from '@/types';
import { TeamHeroRegion } from './TeamHeroRegion';

const FRAMES_ITSELF: ReadonlySet<TeamHeroRef['kind']> = new Set([
  'assessment',
  'target',
  'goal',
]);

export const HubPinnedHero: React.FC<
  React.ComponentProps<typeof TeamHeroRegion> & { kind: TeamHeroRef['kind'] }
> = ({ kind, ...region }) => {
  const { t } = useTranslation();
  const hero = <TeamHeroRegion {...region} />;
  return FRAMES_ITSELF.has(kind) ? (
    hero
  ) : (
    <Section first label={teamHeroKindLabel(t, kind)}>
      {hero}
    </Section>
  );
};

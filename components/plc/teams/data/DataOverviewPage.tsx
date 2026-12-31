
import React, { useMemo, useState } from 'react';
import { usePlcAggregate } from '@/hooks/usePlcAggregate';
import { usePlcAssessments } from '@/hooks/usePlcAssessments';
import { usePlcLearningTargets } from '@/hooks/useLearningTargets';
import { Section } from '@/components/plc/redesignMockup/ui';
import { DataOverviewView } from './DataOverviewView';
import { ManageTargetsModal } from './ManageTargetsModal';
import {
  AssessmentHeroFromModel,
  GoalSection,
  TargetHeroFromInput,
} from './heroes';
import { buildTagQuestionSets, lowestTargetId } from './dataOverviewModel';
import type { TeamPageProps } from '@/components/plc/teams/types';
import { TeamHeroRegion } from '@/components/plc/teams/heroes/TeamHeroRegion';
import { useTeamShellActions } from './teamShellActions';
import { useTeamNav } from '@/components/plc/teams/TeamNavContext';
import { teamUsesPlcHome } from '@/components/plc/teams/teamSections';
import { TEAM_LANDING_CARD_CATALOG } from '@/config/teamTypePresets';
import {
  useDataOverviewModel,
  useMeetingStrip,
  usePlcNavigation,
} from './useDataOverview';
import { useQuizQuestionTags } from './useQuizQuestionTags';

export const ManageTargetsForPlc: React.FC<{
  plcId: string;
  onClose: () => void;
}> = ({ plcId, onClose }) => {
  const targets = usePlcLearningTargets(plcId);
  const { aggregates } = usePlcAggregate(plcId);
  const { assessments } = usePlcAssessments(plcId);
  const sets = useMemo(
    () => buildTagQuestionSets(aggregates, assessments),
    [aggregates, assessments]
  );
  const [pickedSetId, setPickedSetId] = useState<string | null>(null);
  const shownSet = sets.find((s) => s.assessmentId === pickedSetId) ?? null;
  if (!shownSet && sets[0]) setPickedSetId(sets[0].assessmentId);
  const tagEditor = useQuizQuestionTags(plcId, shownSet?.quizGroupId ?? null);
  if (targets.loading) return null;
  return (
    <ManageTargetsModal
      tagEditor={tagEditor}
      selectedSetId={pickedSetId}
      onSelectSet={setPickedSetId}
      list={targets.list}
      questionSets={sets}
      onSave={targets.save}
      onClose={onClose}
    />
  );
};

export default function DataOverviewPage({
  plc,
  layout,
  isLead,
  onChangeHero,
  onNavigate,
}: TeamPageProps) {
  const heroRef =
    layout.hero.mode === 'pinned' ? (layout.hero.ref ?? null) : null;
  const { model, input } = useDataOverviewModel(plc, heroRef);
  const strip = useMeetingStrip(plc);
  const nav = usePlcNavigation(plc.id);
  const { openMyItems } = useTeamShellActions();
  const teamNav = useTeamNav();
  const [targetsOpen, setTargetsOpen] = useState(false);
  const cards = teamUsesPlcHome(layout)
    ? (TEAM_LANDING_CARD_CATALOG.dataOverview ?? layout.cards)
    : layout.cards;
  const assessmentsOn = layout.pages.some(
    (p) => p.id === 'assessments' && p.enabled
  );

  const targetId =
    heroRef?.kind === 'target'
      ? heroRef.targetId
      : !heroRef && layout.heroRule === 'lowestTarget'
        ? lowestTargetId(input)
        : null;
  const goalLeads =
    heroRef?.kind === 'goal' || (!heroRef && layout.heroRule === 'teamGoal');

  const ownsPin =
    !heroRef ||
    heroRef.kind === 'assessment' ||
    heroRef.kind === 'target' ||
    heroRef.kind === 'goal';
  const hero = !ownsPin ? (
    <Section first>
      <TeamHeroRegion
        plc={plc}
        layout={layout}
        isLead={isLead}
        onChangeHero={onChangeHero}
        onNavigate={onNavigate}
      />
    </Section>
  ) : targetId ? (
    <TargetHeroFromInput
      input={input}
      model={model}
      targetId={targetId}
      isLead={isLead}
      pinned={heroRef?.kind === 'target'}
      pinnedBy={heroRef ? layout.hero.pinnedBy?.name : undefined}
    />
  ) : goalLeads ? (
    <Section first>
      <GoalSection
        plc={plc}
        isLead={isLead}
        hero
        pinned={heroRef?.kind === 'goal'}
        pinnedBy={heroRef ? layout.hero.pinnedBy?.name : undefined}
        {...(heroRef?.kind === 'goal' ? { goalId: heroRef.goalId } : {})}
      />
    </Section>
  ) : model.featured ? (
    <AssessmentHeroFromModel
      plc={plc}
      model={model}
      isLead={isLead}
      pinnedBy={heroRef ? layout.hero.pinnedBy?.name : undefined}
    />
  ) : null;

  return (
    <>
      <DataOverviewView
        model={model}
        isLead={isLead}
        cards={cards}
        hero={hero}
        goal={
          goalLeads ? null : (
            <GoalSection plc={plc} isLead={isLead} />
          )
        }
        strip={{
          ...strip,
          onOpenNote: nav.openNotes,
          onViewItems: openMyItems ?? nav.openNotes,
        }}
        onManageTargets={() => teamNav.navigate('targets')}
        onTagQuestions={() => setTargetsOpen(true)}
        onOpenAssessment={nav.openAssessment}
        onAllAssessments={assessmentsOn ? nav.allAssessments : undefined}
      />
      {targetsOpen && (
        <ManageTargetsForPlc
          plcId={plc.id}
          onClose={() => setTargetsOpen(false)}
        />
      )}
    </>
  );
}

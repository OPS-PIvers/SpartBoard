
import { createElement } from 'react';
import type { TeamHeroRef } from '@/types';
import { AssessmentHero, GoalHero, TargetHero } from './heroes';
import type { TeamHeroRenderer } from '@/components/plc/teams/types';

export const assessmentHero: TeamHeroRenderer = (props) =>
  createElement(AssessmentHero, props);
export const targetHero: TeamHeroRenderer = (props) =>
  createElement(TargetHero, props);
export const goalHero: TeamHeroRenderer = (props) =>
  createElement(GoalHero, props);
export const latestAssessmentHero: TeamHeroRenderer = (props) =>
  createElement(AssessmentHero, { ...props, heroRef: null });

export const DATA_OVERVIEW_HEROES: Partial<
  Record<TeamHeroRef['kind'], TeamHeroRenderer>
> = {
  assessment: assessmentHero,
  target: targetHero,
  goal: goalHero,
};

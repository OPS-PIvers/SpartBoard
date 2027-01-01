import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  ClipboardList,
  FileText,
  Home,
  Library,
  Target,
} from 'lucide-react';
import { PlcHomeView } from '@/components/plc/teams/home/PlcHomeView';
import type {
  PlcAssessmentAggregate,
  PlcGoal,
  PlcUpdate,
  TeamHeroRef,
} from '@/types';
import { isTeamCardId } from '@/config/teamTypePresets';
import { CalendarEmbed } from '@/components/plc/redesignMockup/BuildingMock';
import { LatestUpdatesView } from '@/components/plc/teams/updates/LatestUpdatesCard';
import { CalendarCardView } from '@/components/plc/teams/building/CalendarCard';
import type { GoalCoachResult } from '@/config/goalCoachRubric';
import {
  TeamShell,
  type ShellPage,
} from '@/components/plc/redesignMockup/TeamShell';
import {
  AGGREGATES,
  ASSESSMENTS,
  LEARNING_TARGETS,
  MOCK_NOW,
  PLC_TEAM,
  SHORT_TITLES,
} from '@/components/plc/redesignMockup/fixtures';
import { DataOverviewView } from '../DataOverviewView';
import {
  AssessmentHeroView,
  MasteryView,
  TagPrompt,
} from '../DataOverviewSections';
import { GoalView } from '../GoalView';
import { TargetHeroView } from '../TargetHeroView';
import { ManageTargetsModal } from '../ManageTargetsModal';
import {
  buildDataOverviewModel,
  buildTagQuestionSets,
  findTargetMastery,
} from '../dataOverviewModel';
import { BUILT_IN_TEAM_TYPE_PRESETS } from '@/config/teamTypePresets';
import { BUILT_IN_ROUTINE_GUIDE_ROUTINES } from '@/config/routineGuide';
import { GoalEditorModal } from '@/components/plc/goals/GoalEditorModal';
import { SectionLabel } from '@/components/common/SectionLabel';

const ROUTINES = [...BUILT_IN_ROUTINE_GUIDE_ROUTINES].sort((a, b) =>
  a.name.localeCompare(b.name)
);

const PAGES: ShellPage[] = [
  { id: 'data', label: 'Data overview', icon: BarChart3 },
  { id: 'assessments', label: 'Assessments', icon: ClipboardList },
  { id: 'docs', label: 'Notes & Docs', icon: FileText },
  { id: 'resources', label: 'Resources', icon: Library },
];

const HOME_PAGES: ShellPage[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'data', label: 'Data overview', icon: BarChart3 },
  { id: 'assessments', label: 'Assessments', icon: ClipboardList },
  { id: 'docs', label: 'Notes & Docs', icon: FileText },
  { id: 'resources', label: 'Resources', icon: Library },
];

const HOME_TOOLS = [
  {
    id: 'assessments',
    label: 'Assessments',
    icon: ClipboardList,
    meta: '12 assessments · 2 open',
  },
  {
    id: 'docs',
    label: 'Notes & Docs',
    icon: FileText,
    meta: 'Last note Oct 2',
  },
  {
    id: 'targets',
    label: 'Learning targets',
    icon: Target,
    meta: '14 targets',
  },
  {
    id: 'resources',
    label: 'Resources',
    icon: Library,
    meta: '6 links · 3 boards',
  },
];

const STRIP = {
  nextMeeting: 'Thu, Oct 9 · 3:15 PM',
  openItems: { total: 5, mine: 2 },
  onOpenNote: () => undefined,
  onViewItems: () => undefined,
};

const TEACHERS = ['t1', 't2', 't3', 't4', 't5'];

const UPDATES: PlcUpdate[] = [
  {
    id: 'u1',
    title: 'Unit 4 CFA moved to Oct 16',
    body: 'Give it in class Thursday so we can score together Friday.',
    authorUid: 't1',
    authorName: 'Priya Shah',
    createdAt: MOCK_NOW - 86400000,
    updatedAt: MOCK_NOW - 86400000,
    pinned: false,
    requiresAck: false,
    inDigest: true,
    reactions: {},
  },
  {
    id: 'u2',
    title: 'Reteach groups posted',
    body: 'Groups for the ratio reteach are in Notes & Docs.',
    authorUid: 't2',
    authorName: 'Dan Ortiz',
    createdAt: MOCK_NOW - 3 * 86400000,
    updatedAt: MOCK_NOW - 3 * 86400000,
    pinned: false,
    requiresAck: false,
    inDigest: true,
    reactions: {},
  },
];

const CALENDAR = (
  <CalendarCardView
    url="https://calendar.google.com/calendar/embed?src=plc%40example.org"
    embed={
      <CalendarEmbed
        name="Grade 7 math PLC"
        events={[
          ['Thu Oct 9', 'PLC meeting, 3:15 PM'],
          ['Thu Oct 16', 'Unit 4 CFA'],
          ['Fri Oct 17', 'Score together'],
        ]}
      />
    }
  />
);

const GOAL: PlcGoal = {
  id: 'g1',
  title:
    'By May 2027, 80% of students score 75% or higher on unit CFAs, up from 58% on Unit 1, through weekly small-group reteach.',
  measure: 'Students at 75% or higher',
  baseline: 58,
  current: 64,
  target: 80,
  practices: [{ id: 'p1', text: 'Weekly small-group reteach' }],
  order: 0,
  createdBy: 't1',
  createdAt: MOCK_NOW,
  updatedAt: MOCK_NOW,
};

const COACH_RESULT: GoalCoachResult = {
  criteria: [
    { id: 'student-focused', label: 'Student-focused', met: true, reason: '' },
    { id: 'named-measure', label: 'Named measure', met: true, reason: '' },
    {
      id: 'baseline-target',
      label: 'Baseline and target',
      met: true,
      reason: '',
    },
    { id: 'time-frame', label: 'Time frame', met: true, reason: '' },
    {
      id: 'practice-change',
      label: 'Practice change',
      met: false,
      reason: 'Small-group reteach is named but not how often or for whom.',
    },
  ],
  suggestions: [
    {
      criterionId: 'practice-change',
      suggestedEdit:
        'through a weekly 20-minute small-group reteach for students under 75% on each CFA.',
    },
  ],
};

const untag = (a: PlcAssessmentAggregate): PlcAssessmentAggregate => {
  const copy = { ...a };
  delete copy.perTarget;
  delete copy.perStandard;
  return copy;
};

function readParams() {
  const params = new URLSearchParams(window.location.search);
  const hero = params.get('hero');
  return {
    screen: params.get('screen') === 'targets' ? 'targets' : 'plc',
    lead: params.get('role') !== 'member',
    tagged: params.get('tagged') !== '0',
    hero:
      hero === 'target' || hero === 'goal' || hero === 'latest'
        ? hero
        : 'assessment',
    coach: params.get('coach') === '1',
    capture: params.get('capture') === '1',
    empty: params.get('empty') === '1',
    edit: params.get('edit'),
    page: params.get('page') === 'home' ? 'home' : 'data',
    cards: params.has('cards')
      ? (params.get('cards') ?? '').split(',').filter(isTeamCardId)
      : null,
  };
}

export const TeamsPlcDataDevHarness: React.FC = () => {
  const [initial] = useState(readParams);
  const [screen, setScreen] = useState(initial.screen);
  const [page, setPage] = useState(initial.page);
  const [targetSetId, setTargetSetId] = useState<string | null>(null);
  const [editing, setEditing] = useState<PlcGoal | 'new' | null>(
    initial.edit === 'new' ? 'new' : initial.edit === '1' ? GOAL : null
  );
  const { lead, tagged, empty, hero: heroKind } = initial;
  const aggregates = useMemo(
    () => (empty ? [] : tagged ? AGGREGATES : AGGREGATES.map(untag)),
    [empty, tagged]
  );
  const heroRef: TeamHeroRef | null =
    heroKind === 'assessment'
      ? { kind: 'assessment', assessmentId: 'u3' }
      : heroKind === 'target'
        ? { kind: 'target', targetId: '7.RP.1' }
        : heroKind === 'goal'
          ? { kind: 'goal', goalId: 'g1' }
          : null;
  const input = {
    aggregates,
    assessments: ASSESSMENTS,
    targets: LEARNING_TARGETS,
    teacherUids: TEACHERS,
    heroRef,
    shortTitles: SHORT_TITLES,
  };
  const model = buildDataOverviewModel(input);
  const titles = Object.fromEntries(ASSESSMENTS.map((a) => [a.id, a.title]));
  const goal = (heroAsHero: boolean) => (
    <GoalView
      goal={GOAL}
      practices={['Weekly small-group reteach']}
      isLead={lead}
      hero={heroAsHero}
      pinned={heroAsHero}
      pinnedBy="Priya Shah"
      onEdit={setEditing}
      onAdd={() => setEditing('new')}
      coach={() => Promise.resolve(COACH_RESULT)}
      initialResult={initial.coach ? COACH_RESULT : null}
    />
  );

  const heroNode =
    heroKind === 'target' ? (
      <TargetHeroView
        row={findTargetMastery(input, '7.RP.1')}
        titles={titles}
        shortTitles={SHORT_TITLES}
        cutoffs={model.cutoffs}
        isLead={lead}
        pinned
        pinnedBy="Priya Shah"
        onChange={() => undefined}
      />
    ) : heroKind === 'goal' ? (
      <section className="pb-6 pt-6">{goal(true)}</section>
    ) : model.featured ? (
      <AssessmentHeroView
        featured={model.featured}
        newer={model.newer}
        isLead={lead}
        pinnedBy="Priya Shah"
        onChange={() => undefined}
        onOpenResults={() => undefined}
        onShowLatest={() => undefined}
      />
    ) : null;

  return (
    <div
      className={`flex flex-col bg-white font-sans ${initial.capture ? 'min-h-screen' : 'h-screen h-dvh overflow-hidden'}`}
    >
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-4 border-b border-slate-200 bg-slate-100 px-4 py-2 text-xs text-slate-700">
        <SectionLabel as="span" size="inherit" block={false}>
          Build
        </SectionLabel>
        <span className="py-1">
          screen={screen} · role={lead ? 'lead' : 'member'} · tagged=
          {tagged ? '1' : '0'} · hero={heroKind}
        </span>
      </div>
      <div
        className={initial.capture ? 'flex flex-1 flex-col' : 'min-h-0 flex-1'}
      >
        <TeamShell
          team={PLC_TEAM}
          pages={initial.page === 'home' ? HOME_PAGES : PAGES}
          activePage={page}
          onPage={(id) => {
            if (id === 'home' || id === 'data') setPage(id);
          }}
          overlay={null}
          onOverlay={() => undefined}
          isLead={lead}
        >
          {page === 'home' ? (
            <PlcHomeView
              model={model}
              cards={initial.cards ?? BUILT_IN_TEAM_TYPE_PRESETS.plc.cards}
              goal={goal(false)}
              updates={
                <LatestUpdatesView
                  updates={UPDATES}
                  isLead={lead}
                  myUid="t1"
                  myAcks={{}}
                />
              }
              calendar={CALENDAR}
              mastery={
                model.mastery ? (
                  <MasteryView
                    layer={model.mastery}
                    isLead={lead}
                    onManageTargets={() => setScreen('targets')}
                  />
                ) : lead ? (
                  <TagPrompt onTag={() => setScreen('targets')} />
                ) : null
              }
              tools={HOME_TOOLS.map((tool) => ({
                ...tool,
                onOpen: () => undefined,
              }))}
              strip={STRIP}
              onOpenDataOverview={() => setPage('data')}
              onOpenAssessment={() => undefined}
              onAllAssessments={() => undefined}
            />
          ) : (
            <DataOverviewView
              model={model}
              isLead={lead}
              cards={initial.cards ?? BUILT_IN_TEAM_TYPE_PRESETS.plc.cards}
              hero={heroNode}
              goal={goal(false)}
              strip={{
                nextMeeting: 'Thu, Oct 9 · 3:15 PM',
                openItems: { total: 5, mine: 2 },
                onOpenNote: () => undefined,
                onViewItems: () => undefined,
              }}
              onManageTargets={() => setScreen('targets')}
              onOpenAssessment={() => undefined}
              onAllAssessments={() => undefined}
            />
          )}
          {editing && (
            <GoalEditorModal
              goal={editing === 'new' ? null : editing}
              nextOrder={1}
              routines={ROUTINES}
              gradeLevels={['6-8']}
              onSave={() => Promise.resolve()}
              onClose={() => setEditing(null)}
            />
          )}
          {screen === 'targets' && (
            <ManageTargetsModal
              list={{ targets: LEARNING_TARGETS, updatedAt: MOCK_NOW }}
              questionSets={buildTagQuestionSets(aggregates, ASSESSMENTS)}
              selectedSetId={targetSetId}
              onSelectSet={setTargetSetId}
              onSave={() => Promise.resolve()}
              onClose={() => setScreen('plc')}
            />
          )}
        </TeamShell>
      </div>
    </div>
  );
};

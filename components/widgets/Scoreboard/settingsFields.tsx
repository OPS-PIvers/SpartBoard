import React, { useEffect, useMemo, useState } from 'react';
import { useDashboard } from '@/context/useDashboard';
import { ImportClassSelect } from '@/components/common/ImportClassSelect';
import { useImportClass } from '@/components/common/useImportClass';
import {
  WidgetData,
  ScoreboardConfig,
  ScoreboardTeam,
  RandomConfig,
  RandomGroup,
} from '@/types';
import { useDebounce } from '@/hooks/useDebounce';
import {
  Plus,
  Trash2,
  Users,
  RefreshCw,
  LayoutGrid,
  List,
  Workflow,
} from 'lucide-react';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { followLeaderId, liveConnections } from '@/utils/connectionEngine';
import { openConnectionEditor } from '@/context/connectionsUiStore';
import { useConnectionWidgetTitle } from '@/hooks/useConnectionWidgetTitle';
import { useDialog } from '@/context/useDialog';
import { useRosterGroupsGate } from '@/hooks/useRosterGroupsGate';
import { Button } from '@/components/common/Button';
import {
  SCOREBOARD_COLORS as TEAM_COLORS,
  scoreboardTeamLetter,
} from '@/config/scoreboard';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { useTranslation } from 'react-i18next';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { groupMakerGroups } from '@/utils/rosterGroups';
import { appendScoreHistory } from './history';

const TeamNameInput: React.FC<
  {
    value: string;
    onUpdate: (val: string) => void;
    placeholder?: string;
    className?: string;
  } & React.InputHTMLAttributes<HTMLInputElement>
> = ({ value, onUpdate, placeholder, className, ...rest }) => {
  const [localValue, setLocalValue] = React.useState(value);
  const [prevValue, setPrevValue] = React.useState(value);
  const debouncedValue = useDebounce(localValue, 500);

  // Sync with prop changes (e.g. undo/redo) using derived state
  if (value !== prevValue) {
    setPrevValue(value);
    setLocalValue(value);
  }

  // Sync debounced value to parent
  useEffect(() => {
    if (debouncedValue !== value) {
      onUpdate(debouncedValue);
    }
  }, [debouncedValue, value, onUpdate]);

  return (
    <input
      value={localValue}
      onChange={(e) => setLocalValue(e.target.value)}
      className={className}
      placeholder={placeholder}
      {...rest}
    />
  );
};

export const ScoreboardSettings: React.FC<{
  widget: WidgetData;
  showLayout?: boolean;
}> = ({ widget, showLayout = true }) => {
  const { t } = useTranslation();
  const {
    updateWidget,
    updateDashboard,
    activeDashboard,
    addToast,
    rosters,
    activeRosterId,
  } = useDashboard();
  const { showConfirm } = useDialog();
  const titleOf = useConnectionWidgetTitle();
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [useGroupNames, setUseGroupNames] = useState(false);
  const config = widget.config as ScoreboardConfig;
  const teams = Array.isArray(config.teams) ? config.teams : [];
  const layout = config.layout ?? 'cards';

  // While teams follow a connected Randomizer, its groups decide which teams exist.
  const connectionsOn = useConnectionsEnabled();
  const leaderId = connectionsOn
    ? followLeaderId(
        activeDashboard?.connections,
        activeDashboard?.widgets ?? [],
        widget.id,
        'teams'
      )
    : undefined;
  const leaderRandomizer = leaderId
    ? activeDashboard?.widgets.find(
        (w) => w.id === leaderId && w.type === 'random'
      )
    : undefined;

  // A Review leader also owns the teams; its next sync overwrites hand edits.
  const leaderIsReview =
    !!leaderId &&
    activeDashboard?.widgets.some(
      (w) => w.id === leaderId && w.type === 'review'
    ) === true;
  const teamsFollowed = !!leaderRandomizer || leaderIsReview;

  const editConnection = () => {
    if (!activeDashboard || !leaderRandomizer) return;
    const live = liveConnections(
      activeDashboard.connections,
      activeDashboard.widgets
    );
    // The Randomizer's Sequence opens with this Follow as a side card; otherwise the Follow alone.
    const target =
      live.find(
        (c) =>
          c.kind === 'sequence' &&
          c.steps.some((s) =>
            s.actions.some((a) => a.widgetId === leaderRandomizer.id)
          )
      ) ??
      live.find(
        (c) =>
          c.kind === 'follow' &&
          c.followerId === widget.id &&
          c.leaderId === leaderRandomizer.id
      );
    if (target) {
      openConnectionEditor(
        activeDashboard.id,
        target,
        activeDashboard.connections ?? []
      );
    }
  };

  // --- Class groups (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D17/D20) ---
  const rosterGroupsEnabled = useRosterGroupsGate();
  // Resync reads the class the linked teams came from.
  const linkedRosterId =
    rosters.find((r) =>
      r.groups?.some((g) =>
        teams.some((team) => team.linkedRosterGroupId === g.id)
      )
    )?.id ?? null;
  const importClass = useImportClass(linkedRosterId);
  const starRoster = useMemo(
    () => rosters.find((r) => r.id === activeRosterId) ?? rosters[0],
    [rosters, activeRosterId]
  );
  const activeRoster = importClass.perWidget
    ? (importClass.roster ?? undefined)
    : starRoster;
  const rosterGroups = useMemo(
    () => groupMakerGroups(activeRoster),
    [activeRoster]
  );
  const hasLinkedTeams = teams.some((team) => team.linkedRosterGroupId);

  const importClassGroups = async () => {
    if (!activeRoster || rosterGroups.length === 0) return;
    if (teams.length > 0) {
      const ok = await showConfirm(
        t('widgetSettings.scoreboard.replaceTeamsBody', {
          count: teams.length,
        }),
        {
          title: t('widgetSettings.scoreboard.replaceTeamsTitle'),
          confirmLabel: t('widgetSettings.scoreboard.replaceTeamsConfirm'),
          variant: 'danger',
        }
      );
      if (!ok) return;
    }
    const onRoster = new Set(activeRoster.students.map((st) => st.id));
    const newTeams: ScoreboardTeam[] = rosterGroups.map((group, i) => ({
      id: crypto.randomUUID(),
      // Default off: a group can be named "Tier 3 Intervention" and a team
      // name is projected (D17).
      name: useGroupNames
        ? group.name
        : t('widgetSettings.scoreboard.classTeamName', { count: i + 1 }),
      score: 0,
      color: TEAM_COLORS[i % TEAM_COLORS.length],
      linkedRosterGroupId: group.id,
      memberStudentIds: group.studentIds.filter((id) => onRoster.has(id)),
    }));
    updateWidget(widget.id, { config: { ...config, teams: newTeams } });
    addToast(
      t('widgetSettings.scoreboard.importedClassGroups', {
        count: newTeams.length,
      }),
      'success'
    );
  };

  // Seed once, then independent (D20). Membership is refreshed only here, and
  // never the name or the score — a mid-competition rewrite of who earned what
  // is exactly what the explicit action exists to avoid.
  const resyncMembers = () => {
    if (!activeRoster) return;
    const onRoster = new Set(activeRoster.students.map((st) => st.id));
    let refreshed = 0;
    let unlinked = 0;
    const nextTeams = teams.map((team) => {
      if (!team.linkedRosterGroupId) return team;
      const group = rosterGroups.find((g) => g.id === team.linkedRosterGroupId);
      if (!group) {
        // The group was deleted. Keep the team and its score, drop the dead
        // link — rebuilt explicitly so no `undefined` field reaches Firestore.
        unlinked++;
        const stripped: ScoreboardTeam = {
          id: team.id,
          name: team.name,
          score: team.score,
        };
        if (team.color) stripped.color = team.color;
        if (team.linkedGroupId) stripped.linkedGroupId = team.linkedGroupId;
        return stripped;
      }
      refreshed++;
      return {
        ...team,
        memberStudentIds: group.studentIds.filter((id) => onRoster.has(id)),
      };
    });
    updateWidget(widget.id, { config: { ...config, teams: nextTeams } });
    if (refreshed > 0) {
      addToast(
        t('widgetSettings.scoreboard.resyncedMembers', { count: refreshed }),
        'success'
      );
    }
    if (unlinked > 0) {
      addToast(
        t('widgetSettings.scoreboard.resyncUnlinked', { count: unlinked }),
        'info'
      );
    }
  };

  const setLayout = (next: 'cards' | 'rows') => {
    if (next === layout) return;
    updateWidget(widget.id, { config: { ...config, layout: next } });
  };

  // Find Random Widget
  const randomWidget = useMemo(
    () => activeDashboard?.widgets.find((w) => w.type === 'random'),
    [activeDashboard]
  );

  const importFromRandom = () => {
    // We already check this in the onClick, but keeping it here for safety
    if (!randomWidget) {
      addToast(t('widgetSettings.scoreboard.noRandomizer'), 'error');
      return;
    }

    const randomConfig = randomWidget.config as RandomConfig;
    const lastResult = randomConfig.lastResult;

    if (
      Array.isArray(lastResult) &&
      lastResult.length > 0 &&
      typeof lastResult[0] === 'object' &&
      lastResult[0] !== null &&
      'names' in lastResult[0]
    ) {
      const groups = lastResult as RandomGroup[];
      const newTeams: ScoreboardTeam[] = groups.map((g, i) => {
        // If the random group has an ID, use it to lookup shared name
        let name = t('widgetSettings.scoreboard.groupName', { count: i + 1 });
        let linkedGroupId: string | undefined = undefined;

        if (g.id) {
          linkedGroupId = g.id;
          // Try to find shared name
          const shared = activeDashboard?.sharedGroups?.find(
            (sg) => sg.id === g.id
          );
          if (shared) {
            name = shared.name;
          }
        }

        return {
          id: crypto.randomUUID(),
          name,
          score: 0,
          color: TEAM_COLORS[i % TEAM_COLORS.length],
          linkedGroupId,
        };
      });

      updateWidget(widget.id, {
        config: { ...config, teams: newTeams },
      });
      addToast(
        t('widgetSettings.scoreboard.importedGroups', {
          count: newTeams.length,
        }),
        'success'
      );
    } else {
      addToast(t('widgetSettings.scoreboard.generateGroupsFirst'), 'info');
    }
  };

  const addTeam = () => {
    // First unused letter, so deleting "Team B" frees that name again.
    const taken = new Set(
      teams.map((team) => team.name.trim().toLocaleLowerCase())
    );
    let letterIndex = 0;
    let name = t('widgetSettings.scoreboard.teamName', {
      letter: scoreboardTeamLetter(letterIndex),
    });
    while (taken.has(name.trim().toLocaleLowerCase())) {
      letterIndex += 1;
      name = t('widgetSettings.scoreboard.teamName', {
        letter: scoreboardTeamLetter(letterIndex),
      });
    }

    const newTeam: ScoreboardTeam = {
      id: crypto.randomUUID(),
      name,
      score: 0,
      color: TEAM_COLORS[teams.length % TEAM_COLORS.length],
    };
    updateWidget(widget.id, {
      config: { ...config, teams: [...teams, newTeam] },
    });
  };

  const removeTeam = (id: string) => {
    updateWidget(widget.id, {
      config: { ...config, teams: teams.filter((t) => t.id !== id) },
    });
  };

  const updateTeamName = (id: string, name: string) => {
    const team = teams.find((t) => t.id === id);
    if (team?.linkedGroupId) {
      // Update shared group name
      const sharedGroups = activeDashboard?.sharedGroups ?? [];
      const existing = sharedGroups.find((g) => g.id === team.linkedGroupId);

      let newSharedGroups;
      if (existing) {
        newSharedGroups = sharedGroups.map((g) =>
          g.id === team.linkedGroupId ? { ...g, name } : g
        );
      } else {
        // Should not happen if data is consistent, but safe fallback
        newSharedGroups = [...sharedGroups, { id: team.linkedGroupId, name }];
      }

      updateDashboard({ sharedGroups: newSharedGroups });
    }

    updateWidget(widget.id, {
      config: {
        ...config,
        teams: teams.map((t) => (t.id === id ? { ...t, name } : t)),
      },
    });
  };

  const handleReset = () => {
    const nextConfig: ScoreboardConfig = {
      ...config,
      teams: teams.map((t) => ({ ...t, score: 0 })),
    };
    if (!config.liveQuizWidgetId) {
      nextConfig.history = appendScoreHistory(
        config.history,
        teams.map((t) => ({ teamId: t.id, from: t.score, to: 0 })),
        { kind: 'reset' }
      );
    }
    updateWidget(widget.id, { config: nextConfig });
    setShowResetConfirm(false);
    addToast(t('widgetSettings.scoreboard.scoresReset'), 'info');
  };

  const layoutLabelId = `scoreboard-layout-label-${widget.id}`;

  return (
    <div className="space-y-6">
      {showLayout && (
        <div>
          <SettingsLabel as="span" id={layoutLabelId}>
            {t('widgetSettings.scoreboard.layout')}
          </SettingsLabel>
          <div
            className="flex items-center bg-slate-200/80 rounded-lg p-0.5"
            role="radiogroup"
            aria-labelledby={layoutLabelId}
            {...tourAttr(
              'widget-settings.scoreboard.layout',
              widget.id,
              widget.type
            )}
          >
            {/* no-tour-anchor: radio inside the layout choice, which carries the anchor */}
            <button
              type="button"
              role="radio"
              aria-checked={layout === 'cards'}
              onClick={() => setLayout('cards')}
              className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-all ${
                layout === 'cards'
                  ? 'bg-white text-slate-700 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              {t('widgetSettings.scoreboard.cards')}
            </button>
            {/* no-tour-anchor: radio inside the layout choice, which carries the anchor */}
            <button
              type="button"
              role="radio"
              aria-checked={layout === 'rows'}
              onClick={() => setLayout('rows')}
              className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-all ${
                layout === 'rows'
                  ? 'bg-white text-slate-700 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              {t('widgetSettings.scoreboard.rows')}
            </button>
          </div>
        </div>
      )}

      {leaderRandomizer ? (
        <div className="flex items-center gap-3 py-3 border-y border-slate-200">
          <Workflow
            className="w-4 h-4 text-brand-blue-primary shrink-0"
            aria-hidden="true"
          />
          <span className="flex-1 min-w-0 text-sm font-bold text-slate-700">
            {t('widgetSettings.scoreboard.teamsFromLeader', {
              name: titleOf(leaderRandomizer),
            })}
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={editConnection}
            {...tourAttr(
              'widget-settings.scoreboard.edit-connection',
              widget.id,
              widget.type
            )}
          >
            {t('widgetSettings.scoreboard.editConnection')}
          </Button>
        </div>
      ) : leaderIsReview ? null : (
        <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-2xl flex flex-col gap-3">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-2 text-indigo-900">
              <Users className="w-4 h-4" />
              <span className="text-xs font-black uppercase tracking-wider">
                {t('widgetSettings.scoreboard.importRandomizer')}
              </span>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={importFromRandom}
              disabled={!randomWidget}
              data-testid="import-groups-btn"
              {...tourAttr(
                'widget-settings.scoreboard.import-random-groups',
                widget.id,
                widget.type
              )}
              title={
                !randomWidget
                  ? t('widgetSettings.scoreboard.addRandomizerFirst')
                  : t('widgetSettings.scoreboard.importGroups')
              }
              icon={<RefreshCw className="w-3 h-3" />}
            >
              {t('widgetSettings.scoreboard.importGroups')}
            </Button>
          </div>
        </div>
      )}

      {!teamsFollowed &&
        rosterGroupsEnabled &&
        (rosterGroups.length > 0 ||
          (importClass.perWidget &&
            rosters.some((r) => groupMakerGroups(r).length > 0))) && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col gap-3">
            <div className="flex items-center gap-2 text-slate-700">
              <Users className="w-4 h-4" />
              <span className="text-xs font-black uppercase tracking-wider">
                {t('widgetSettings.scoreboard.classGroups')}
              </span>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={useGroupNames}
                onChange={(e) => setUseGroupNames(e.target.checked)}
                className="rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary/40"
                {...tourAttr(
                  'widget-settings.scoreboard.use-group-names',
                  widget.id,
                  widget.type
                )}
              />
              <span>{t('widgetSettings.scoreboard.useGroupNames')}</span>
            </label>
            {importClass.perWidget && (
              <ImportClassSelect
                value={importClass.rosterId}
                onChange={importClass.setRosterId}
                anchor={tourAttr(
                  'widget-settings.scoreboard.import-class',
                  widget.id,
                  widget.type
                )}
              />
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void importClassGroups()}
              icon={<Plus className="w-3 h-3" />}
              {...tourAttr(
                'widget-settings.scoreboard.import-class-groups',
                widget.id,
                widget.type
              )}
            >
              {t('widgetSettings.scoreboard.importClassGroups', {
                count: rosterGroups.length,
              })}
            </Button>
            {hasLinkedTeams && (
              <Button
                size="sm"
                variant="ghost"
                onClick={resyncMembers}
                icon={<RefreshCw className="w-3 h-3" />}
                {...tourAttr(
                  'widget-settings.scoreboard.resync-members',
                  widget.id,
                  widget.type
                )}
              >
                {t('widgetSettings.scoreboard.resyncMembers')}
              </Button>
            )}
          </div>
        )}

      <div className="space-y-3">
        <div className="flex justify-between items-center h-6">
          <SettingsLabel className="mb-0">
            {t('widgetSettings.scoreboard.teamsCount', {
              count: teams.length,
            })}
          </SettingsLabel>

          {showResetConfirm ? (
            <div className="flex items-center gap-2 animate-in fade-in slide-in-from-right-2 duration-200">
              <span className="text-xxs font-bold text-slate-500">
                {t('widgetSettings.scoreboard.confirmReset')}
              </span>
              <button
                onClick={handleReset}
                className="text-xxs font-bold text-white bg-red-500 hover:bg-red-600 px-2 py-0.5 rounded-sm transition-colors"
                {...tourAttr(
                  'widget-settings.scoreboard.confirm-reset',
                  widget.id,
                  widget.type
                )}
              >
                {t('widgetSettings.scoreboard.yes')}
              </button>
              <button
                onClick={() => setShowResetConfirm(false)}
                className="text-xxs font-bold text-slate-500 hover:text-slate-700 px-1"
                {...tourAttr(
                  'widget-settings.scoreboard.cancel-reset',
                  widget.id,
                  widget.type
                )}
              >
                {t('widgetSettings.scoreboard.no')}
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowResetConfirm(true)}
              className="text-xxs font-bold text-red-500 hover:text-red-600 underline"
              {...tourAttr(
                'widget-settings.scoreboard.reset-scores',
                widget.id,
                widget.type
              )}
            >
              {t('widgetSettings.scoreboard.resetScores')}
            </button>
          )}
        </div>

        <div className="space-y-2 max-h-60 overflow-y-auto pr-1 custom-scrollbar pb-1">
          {teams.map((team, teamIndex) => (
            <div
              key={team.id}
              className="flex gap-2 items-center bg-white p-2 rounded-xl border border-slate-200"
            >
              <div
                className={`w-3 h-3 rounded-full shrink-0 ${team.color ?? 'bg-slate-300'}`}
              />
              <TeamNameInput
                value={team.name}
                onUpdate={(val) => updateTeamName(team.id, val)}
                className="flex-1 text-xs font-bold text-slate-700 bg-transparent outline-hidden"
                placeholder={t('widgetSettings.scoreboard.teamNamePlaceholder')}
                {...tourFieldAttr(
                  'widget-settings.scoreboard.team-name',
                  widget.type,
                  `team-${teamIndex + 1}`
                )}
                data-tour-widget={widget.id}
              />
              {team.linkedRosterGroupId && (
                <span
                  className="flex items-center gap-1 text-xxs font-bold text-slate-400 tabular-nums shrink-0"
                  title={t('widgetSettings.scoreboard.membersTitle')}
                >
                  <Users className="w-3 h-3" />
                  {team.memberStudentIds?.length ?? 0}
                </span>
              )}
              <div className="text-xs font-mono text-slate-400 w-8 text-right">
                {team.score}
              </div>
              {!teamsFollowed && (
                <button
                  onClick={() => removeTeam(team.id)}
                  className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                  {...tourFieldAttr(
                    'widget-settings.scoreboard.delete-team',
                    widget.type,
                    `team-${teamIndex + 1}`
                  )}
                  data-tour-widget={widget.id}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        {!teamsFollowed && (
          <Button
            onClick={addTeam}
            className="w-full py-3 border-2 border-dashed border-slate-200 text-slate-400 hover:border-brand-blue-primary hover:text-brand-blue-primary"
            variant="ghost"
            icon={<Plus className="w-4 h-4" />}
            {...tourAttr(
              'widget-settings.scoreboard.add-team',
              widget.id,
              widget.type
            )}
          >
            {t('widgetSettings.scoreboard.addTeam')}
          </Button>
        )}
      </div>
    </div>
  );
};

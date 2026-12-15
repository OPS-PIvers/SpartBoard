// The Admin Settings tab: live defaults plus the save, around the presentational view.

import React from 'react';

import { useDashboard } from '@/context/useDashboard';
import { useTeamTypeDefaults } from '@/hooks/useTeamLayout';
import { logError } from '@/utils/logError';
import type { GoalCoachCriterion, PlcGroupType, TeamTypePreset } from '@/types';
import { TeamTypeDefaultsView } from './TeamTypeDefaultsView';
import { saveTeamTypeDefaults } from './saveTeamTypeDefaults';
import { Spinner } from '@/components/common/Spinner';

export const TeamTypeDefaultsPanel: React.FC = () => {
  const defaults = useTeamTypeDefaults();
  const { addToast } = useDashboard();

  const handleSave = async (
    type: PlcGroupType,
    preset: TeamTypePreset,
    rubric?: GoalCoachCriterion[]
  ) => {
    try {
      await saveTeamTypeDefaults(type, preset, rubric);
    } catch (err) {
      logError('TeamTypeDefaultsPanel.save', err, { type });
      addToast('That change could not be saved.', 'error');
      throw err;
    }
  };

  if (!defaults) {
    return (
      <div className="flex justify-center py-12">
        <Spinner size="md" tone="muted" />
      </div>
    );
  }
  return <TeamTypeDefaultsView defaults={defaults} onSave={handleSave} />;
};

import React from 'react';

import { useDashboard } from '@/context/useDashboard';
import { useTeamTypeDefaults } from '@/hooks/useTeamLayout';
import { logError } from '@/utils/logError';
import type { GoalCoachCriterion, PlcGroupType, TeamTypePreset } from '@/types';
import { TeamTypeDefaultsView } from './TeamTypeDefaultsView';
import { saveTeamTypeDefaults } from './saveTeamTypeDefaults';
import { PageSkeleton } from '@/components/common/PageSkeleton';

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
      <PageSkeleton
        layout="list"
        plain
        rows={3}
        toolbar={false}
        padded={false}
      />
    );
  }
  return <TeamTypeDefaultsView defaults={defaults} onSave={handleSave} />;
};

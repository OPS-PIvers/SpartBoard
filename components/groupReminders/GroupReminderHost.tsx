import React from 'react';
import type { ClassRoster } from '@/types';
import { useDashboard } from '@/context/useDashboard';
import { GroupReminderLayer } from './GroupReminderLayer';

const NO_ROSTERS: ClassRoster[] = [];

export const GroupReminderHost: React.FC = () => {
  const { rosters } = useDashboard();
  return (
    <GroupReminderLayer
      rosters={Array.isArray(rosters) ? rosters : NO_ROSTERS}
    />
  );
};

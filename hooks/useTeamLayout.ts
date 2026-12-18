import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { TEAM_TYPE_DEFAULTS_SETTINGS_DOC } from '@/config/teamTypePresets';
import type {
  PlcFeatureSettings,
  PlcTeamLayout,
  TeamTypeDefaults,
} from '@/types';
import {
  normalizeTeamTypeDefaults,
  toStoredTeamLayout,
} from '@/utils/teamLayout';
import { callPlcSettings } from '@/utils/plcSettingsClient';

const EMPTY_DEFAULTS: TeamTypeDefaults = { types: {} };

export interface TeamTypeDefaultsState {
  defaults: TeamTypeDefaults | null;
  failed: boolean;
}

const LOADING: TeamTypeDefaultsState = { defaults: null, failed: false };

export function useTeamTypeDefaultsState(
  enabled: boolean = true
): TeamTypeDefaultsState {
  const [state, setState] = useState<TeamTypeDefaultsState>(LOADING);

  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(
      doc(db, 'admin_settings', TEAM_TYPE_DEFAULTS_SETTINGS_DOC),
      (snap) =>
        setState({
          defaults: snap.exists()
            ? normalizeTeamTypeDefaults(snap.data())
            : EMPTY_DEFAULTS,
          failed: false,
        }),
      () => setState({ defaults: EMPTY_DEFAULTS, failed: true })
    );
  }, [enabled]);

  return state;
}

export function useTeamTypeDefaults(
  enabled: boolean = true
): TeamTypeDefaults | null {
  return useTeamTypeDefaultsState(enabled).defaults;
}

export async function saveTeamLayout(
  plcId: string,
  layout: PlcTeamLayout,
  features: Partial<PlcFeatureSettings> = {}
): Promise<void> {
  await callPlcSettings({
    action: 'setLayout',
    plcId,
    layout: toStoredTeamLayout(layout),
    features,
  });
}

export async function resetTeamLayout(plcId: string): Promise<void> {
  await callPlcSettings({ action: 'setLayout', plcId, layout: null });
}

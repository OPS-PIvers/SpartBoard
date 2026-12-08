// Share a library rubric with one of the teacher's PLCs from the rubric editor.
import { useState } from 'react';
import type { Plc, Rubric } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { usePlcs } from '@/hooks/usePlcs';
import { writePlcRubricEntry } from '@/hooks/usePlcRubrics';
import { canEditPlcContent, getPlcMemberEmail } from '@/utils/plc';
import { PlcShareTargetModal } from '@/components/plc/PlcShareTargetModal';
import { logError } from '@/utils/logError';

interface Options {
  enabled: boolean;
  onStatus: (message: string, tone: 'success' | 'error') => void;
}

export const useRubricPlcShare = ({ enabled, onStatus }: Options) => {
  const { user } = useAuth();
  const { showConfirm } = useDialog();
  const { plcs } = usePlcs({ enabled });
  const [target, setTarget] = useState<Rubric | null>(null);
  const editablePlcs: Plc[] = user
    ? plcs.filter((plc) => canEditPlcContent(plc, user.uid))
    : [];

  const confirm = async (plcId: string): Promise<void> => {
    const plc = editablePlcs.find((p) => p.id === plcId);
    if (!user || !plc || !target) return;
    const title = target.title || 'Untitled rubric';
    const input = {
      rubric: target,
      sharedByName: user.displayName ?? '',
      sharedByEmail:
        getPlcMemberEmail(plc, user.uid) ??
        (user.email ? user.email.toLowerCase() : ''),
    };
    let outcome;
    try {
      outcome = await writePlcRubricEntry(plcId, user.uid, input);
    } catch (err) {
      logError('useRubricPlcShare.share', err, { plcId, rubricId: target.id });
      throw new Error('Could not share this rubric.', { cause: err });
    }
    setTarget(null);
    if (outcome === 'already-shared') {
      const update = await showConfirm(
        `Teammates will see your current version of "${title}".`,
        { title: 'Update the shared copy?', confirmLabel: 'Update' }
      );
      if (!update) return;
      try {
        await writePlcRubricEntry(plcId, user.uid, { ...input, update: true });
        onStatus(`Updated the shared copy of "${title}".`, 'success');
      } catch (err) {
        logError('useRubricPlcShare.update', err, { plcId });
        onStatus('Could not update the shared copy.', 'error');
      }
      return;
    }
    onStatus(
      outcome === 'restored'
        ? `"${title}" is shared with ${plc.name} again.`
        : `"${title}" shared with ${plc.name}.`,
      'success'
    );
  };

  const modal = target ? (
    <PlcShareTargetModal
      plcs={editablePlcs}
      quizTitle={target.title || 'Untitled rubric'}
      onConfirm={confirm}
      onClose={() => setTarget(null)}
    />
  ) : null;

  return {
    canShare: editablePlcs.length > 0,
    share: (rubric: Rubric) => setTarget(rubric),
    modal,
  };
};

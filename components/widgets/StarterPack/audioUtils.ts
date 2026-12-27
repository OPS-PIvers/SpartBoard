import { getAudioCtx } from '@/utils/timeToolAudio';
import { playWinner } from '@/components/widgets/random/audioUtils';
export { getAudioCtx };

export const playCleanUpUnlocked = async (): Promise<void> => {
  const ctx = getAudioCtx();
  if (ctx && ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      // Resume failed — playCleanUp's guard below handles it safely.
    }
  }
  playWinner();
};

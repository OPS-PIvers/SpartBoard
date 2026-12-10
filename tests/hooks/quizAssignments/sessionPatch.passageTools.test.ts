import { describe, it, expect } from 'vitest';
import { sessionOptionsToSessionPatch } from '@/hooks/quizAssignments/sessionPatch';

const gates = {
  timeLimitOn: false,
  scoreOnSubmitOn: false,
  stimulusQuotesOn: false,
  pageProtectionsOn: false,
  reviewGame: false,
};

describe('sessionOptionsToSessionPatch passage tools', () => {
  const opts = { allowStimulusHighlights: true, allowLineReader: false };

  it('writes both switches only with the flag', () => {
    expect(
      sessionOptionsToSessionPatch(opts, { ...gates, passageToolsOn: true })
    ).toMatchObject({ allowStimulusHighlights: true, allowLineReader: false });
    const off = sessionOptionsToSessionPatch(opts, gates);
    expect(off).not.toHaveProperty('allowStimulusHighlights');
    expect(off).not.toHaveProperty('allowLineReader');
  });
});

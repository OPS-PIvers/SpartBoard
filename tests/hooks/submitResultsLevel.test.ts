import { describe, it, expect } from 'vitest';
import {
  publishSubmitLevelWrites,
  submitProtectionEdit,
  submitResultsProtection,
} from '@/hooks/quizAssignments/sessionPatch';
import {
  sharedSubmitResults,
  submitResultsLevel,
} from '@/utils/submitResultsLevel';
import { RESULTS_PROTECTION_DEFAULTS } from '@/types';

const P = {
  watermarkEnabled: false,
  tabWarningEnabled: true,
  tabWarningThreshold: 4,
};

describe('submitResultsLevel', () => {
  it('maps the on-submit switches to Publish levels', () => {
    expect(submitResultsLevel(undefined)).toBe('none');
    expect(submitResultsLevel({ showRightWrongOnSubmit: true })).toBe('none');
    expect(submitResultsLevel({ showScoreOnSubmit: true })).toBe('score-only');
    expect(
      submitResultsLevel({
        showScoreOnSubmit: true,
        showRightWrongOnSubmit: true,
      })
    ).toBe('score-and-responses');
  });

  it('suggests a level and protection only when every target agrees', () => {
    const a = {
      sessionOptions: {
        showScoreOnSubmit: true,
        showRightWrongOnSubmit: true,
        resultsProtection: P,
      },
    };
    expect(sharedSubmitResults([a, a])).toEqual({
      level: 'score-and-responses',
      protection: P,
    });
    expect(
      sharedSubmitResults([a, { sessionOptions: { showScoreOnSubmit: true } }])
    ).toEqual({ level: undefined, protection: undefined });
    expect(sharedSubmitResults([{ sessionOptions: {} }])).toEqual({
      level: undefined,
      protection: undefined,
    });
  });
});

describe('sharedSubmitResults protection', () => {
  it('opens on the default protection students see when none is saved', () => {
    expect(
      sharedSubmitResults([
        {
          sessionOptions: {
            showScoreOnSubmit: true,
            showRightWrongOnSubmit: true,
          },
        },
      ]).protection
    ).toEqual(RESULTS_PROTECTION_DEFAULTS);
  });
});

describe('submitResultsProtection', () => {
  it('applies only with per-question results on', () => {
    expect(submitResultsProtection({ showScoreOnSubmit: true })).toBeNull();
    expect(
      submitResultsProtection({
        showScoreOnSubmit: true,
        showRightWrongOnSubmit: true,
      })
    ).toEqual(RESULTS_PROTECTION_DEFAULTS);
    expect(
      submitResultsProtection({
        showScoreOnSubmit: true,
        showRightWrongOnSubmit: true,
        resultsProtection: P,
      })
    ).toEqual(P);
  });
});

describe('submitProtectionEdit', () => {
  const row = {
    sessionOptions: { showScoreOnSubmit: true, showRightWrongOnSubmit: true },
  };
  it('leaves protection alone without the flag or an on-submit edit', () => {
    expect(
      submitProtectionEdit(row, { showRightWrongOnSubmit: false }, false)
    ).toBeUndefined();
    expect(
      submitProtectionEdit(row, { shuffleQuestions: true }, true)
    ).toBeUndefined();
  });
  it('writes the edited protection', () => {
    expect(submitProtectionEdit(row, { resultsProtection: P }, true)).toEqual(
      P
    );
  });
  it('clears protection when per-question goes off and nothing is published', () => {
    const out = submitProtectionEdit(
      row,
      { showRightWrongOnSubmit: false },
      true
    );
    expect(out).toBeDefined();
    expect(out).not.toEqual(P);
    expect(typeof out).toBe('object');
  });
  it('keeps a published class protection when per-question goes off', () => {
    expect(
      submitProtectionEdit(
        { ...row, scoreVisibility: 'score-only' },
        { showRightWrongOnSubmit: false },
        true
      )
    ).toBeUndefined();
  });
});

describe('publishSubmitLevelWrites', () => {
  it('writes nothing when not applied', () => {
    expect(publishSubmitLevelWrites('score-only', P, false)).toEqual({
      session: {},
      assignment: {},
    });
  });
  it('Score only turns on score on submit and off per-question', () => {
    expect(publishSubmitLevelWrites('score-only', P, true)).toEqual({
      session: { showScoreOnSubmit: true, showRightWrongOnSubmit: false },
      assignment: {
        'sessionOptions.showScoreOnSubmit': true,
        'sessionOptions.showRightWrongOnSubmit': false,
        'sessionOptions.resultsProtection': P,
      },
    });
  });
  it('Score & Responses and Answers turn both on', () => {
    for (const v of [
      'score-and-responses',
      'score-responses-and-answers',
    ] as const) {
      expect(publishSubmitLevelWrites(v, P, true).session).toEqual({
        showScoreOnSubmit: true,
        showRightWrongOnSubmit: true,
      });
    }
  });
  it('Unpublish turns both off and keeps the saved protection', () => {
    expect(publishSubmitLevelWrites('none', undefined, true)).toEqual({
      session: { showScoreOnSubmit: false, showRightWrongOnSubmit: false },
      assignment: {
        'sessionOptions.showScoreOnSubmit': false,
        'sessionOptions.showRightWrongOnSubmit': false,
      },
    });
  });
});

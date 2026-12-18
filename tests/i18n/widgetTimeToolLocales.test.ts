import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_TIME_TOOL_KEYS = [
  'mode',
  'timer',
  'stopwatch',
  'digital',
  'visualRing',
  'alertSound',
  'numberStyle',
  'timerEndAction',
  'switchToVoiceLevel',
  'level',
  'autoSetTrafficLight',
  'stop',
  'slow',
  'go',
  'backspace',
  'confirmTime',
  'closeKeypad',
  'autoPickRandomStudent',
  'autoPickNext',
  'triggerRandomizerWhenTimerEnds',
  'autoRotateStations',
  'rotateStationsClockwise',
  'rotateStationsOnEnd',
  'autoAdvanceNextUpQueue',
  'autoAdvanceNext',
  'advanceQueueOnEnd',
  'adjustStep',
  'adjustStepUnit',
  'addTime',
  'subtractTime',
  'play',
  'pause',
  'reset',
] as const;

describe('EN locale — widgets.timeTool baseline', () => {
  it('has a widgets.timeTool section', () => {
    expect(en).toHaveProperty(['widgets', 'timeTool']);
  });

  it('has all required timeTool keys', () => {
    for (const key of REQUIRED_TIME_TOOL_KEYS) {
      expect(
        en.widgets.timeTool,
        `en.widgets.timeTool.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — widgets.timeTool parity with EN', ({ code, locale }) => {
  it(`${code}: has a widgets.timeTool section`, () => {
    expect(
      locale,
      `${code}.widgets.timeTool section is entirely missing — LOUD bug (no defaultValue fallback)`
    ).toHaveProperty(['widgets', 'timeTool']);
  });

  it(`${code}: has all required timeTool keys (no defaultValue — loud bugs)`, () => {
    for (const key of REQUIRED_TIME_TOOL_KEYS) {
      expect(
        locale,
        `${code}.widgets.timeTool.${key} is missing — LOUD bug (no defaultValue fallback)`
      ).toHaveProperty(['widgets', 'timeTool', key]);
    }
  });
});

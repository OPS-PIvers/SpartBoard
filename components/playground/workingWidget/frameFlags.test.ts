import { describe, expect, it } from 'vitest';
import {
  FLAGS_ASKED_MESSAGE,
  cleanFlags,
  parseWorkingWidgetUrl,
  readFlagsAskedMessage,
  workingWidgetUrl,
  type WorkingWidgetParams,
} from './frameParams';
import { parseSketch } from '@/functions/src/shared/sketch/parse';

const base: WorkingWidgetParams = {
  widgetType: 'quiz',
  fixture: 'typical',
  w: 900,
  h: 520,
  showChrome: true,
  showSettings: false,
  showToolbar: false,
  view: null,
};

describe('Frame feature switches', () => {
  it('carry through the widget page URL', () => {
    const params: WorkingWidgetParams = {
      ...base,
      flags: { 'assigned-tab': true, 'quiz-live-view': false },
    };
    const url = workingWidgetUrl(params);
    expect(url).toContain('on=assigned-tab');
    expect(url).toContain('off=quiz-live-view');
    expect(parseWorkingWidgetUrl(url.slice(url.indexOf('?')))).toEqual({
      ok: true,
      params,
    });
  });

  it('drop ids that are not features', () => {
    expect(cleanFlags({ 'not-a-feature': true, 'assigned-tab': true })).toEqual(
      { 'assigned-tab': true }
    );
    expect(cleanFlags({ 'not-a-feature': true })).toBeUndefined();
    const parsed = parseWorkingWidgetUrl('?type=quiz&on=nope&on=__proto__');
    expect(parsed.ok && parsed.params.flags).toBeUndefined();
  });

  it('reads only well formed reports from the widget page', () => {
    expect(
      readFlagsAskedMessage({
        type: FLAGS_ASKED_MESSAGE,
        flags: [
          { id: 'assigned-tab', base: false },
          { id: 'nope', base: true },
          { id: 'assignment-page', base: 'yes' },
        ],
      })
    ).toEqual([{ id: 'assigned-tab', base: false }]);
    expect(readFlagsAskedMessage({ type: 'other', flags: [] })).toBeNull();
  });

  it('survive a sketch save and load', () => {
    const sketch = parseSketch('s1', {
      frames: [
        {
          id: 'f1',
          name: 'Frame 1',
          x: 0,
          y: 0,
          w: 900,
          h: 520,
          content: {
            kind: 'widget',
            widgetType: 'quiz',
            fixture: 'typical',
            flags: { 'assigned-tab': true, 'Bad Id': true, other: 'x' },
          },
        },
      ],
    });
    const content = sketch.frames[0]?.content;
    expect(content?.kind === 'widget' && content.flags).toEqual({
      'assigned-tab': true,
    });
  });
});

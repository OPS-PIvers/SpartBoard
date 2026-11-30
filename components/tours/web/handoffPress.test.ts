import { describe, expect, it } from 'vitest';
import type { WebTourAction } from '@/types';
import {
  handoffPress,
  stopsForAuthor,
  type HandoffTargetStep,
} from './handoff';

const step = (
  id: string,
  action: WebTourAction,
  name: string,
  extra: { noPress?: boolean; checkValue?: string } = {}
): HandoffTargetStep => ({
  id,
  web: {
    urlPattern: 'https://a.example/*',
    action,
    locator: { role: 'button', name },
    ...extra,
  },
});

describe('what a check does itself', () => {
  it('does clicks and looks, and types or chooses only with a check value', () => {
    expect(
      handoffPress([
        step('a', 'click', 'Add Materials'),
        step('b', 'observe', 'Grades'),
        step('c', 'type', 'Title'),
        step('d', 'type', 'Title', { checkValue: '  Test class  ' }),
        step('e', 'select', 'Period', { checkValue: 'Period 3' }),
        { id: 'm', label: 'A message', message: true },
      ])
    ).toEqual({ a: '', b: '', d: 'Test class', e: 'Period 3' });
  });

  it.each([
    'Submit',
    'Send message',
    'Delete course',
    'Save',
    'Publish',
    'Sign out',
    'Log out',
    'Approve',
    'Finalize grades',
    'Withdraw',
    'Place order',
  ])('stops for the author on a control named %s', (name) => {
    expect(stopsForAuthor(step('a', 'click', name).web)).toBe(true);
    expect(handoffPress([step('a', 'click', name)])).toEqual({});
  });

  it('reads the control text and aria label too, not just its name', () => {
    const named = (locator: HandoffTargetStep['web']['locator']) =>
      stopsForAuthor({ ...step('a', 'click', '').web, locator });
    expect(named({ role: 'button', text: 'Delete' })).toBe(true);
    expect(named({ css: 'button.x', attrs: { ariaLabel: 'Sign out' } })).toBe(
      true
    );
    expect(named({ role: 'button', text: 'Open menu' })).toBe(false);
  });

  it('does not read a lasting word inside another word', () => {
    expect(stopsForAuthor(step('a', 'click', 'Saved items').web)).toBe(false);
    expect(stopsForAuthor(step('a', 'click', 'Postcard').web)).toBe(false);
  });

  it("follows the author's own choice either way", () => {
    expect(
      handoffPress([
        step('a', 'click', 'Submit', { noPress: false }),
        step('b', 'click', 'Open menu', { noPress: true }),
      ])
    ).toEqual({ a: '' });
  });
});

import { describe, expect, it } from 'vitest';
import { webTourListing } from '@/components/tours/webTourListing';
import { listingOfSteps } from '@/functions/src/webTourListing';
import type { GuidedLearningStep } from '@/types';

const at = (urlPattern: string) => ({ web: { urlPattern } });
const message = { message: true };

const cases: [string, unknown[]][] = [
  ['no steps', []],
  ['only a message', [message]],
  ['one site', [at('https://A.test/x'), at('https://a.test:443/y'), {}]],
  ['two sites', [at('https://a.test/'), at('https://b.test/')]],
  ['a message first', [message, at('https://me@a.test/')]],
  ['a wildcard host', [at('https://*.a.test/')]],
  ['an http first step', [at('http://a.test/'), at('https://a.test/')]],
  ['a web value that is not an object', [{ web: 'x' }]],
  ['a urlPattern that is not a string', [{ web: { urlPattern: 5 } }]],
  ['an empty step', [null, at('https://a.test/')]],
  [
    'more steps than play',
    [
      ...Array.from({ length: 200 }, () => at('https://a.test/')),
      at('https://b.test/'),
    ],
  ],
];

describe('web tour listing parity', () => {
  it.each(cases)('matches the server for %s', (_name, steps) => {
    expect(webTourListing(steps as GuidedLearningStep[])).toEqual(
      listingOfSteps(steps)
    );
  });
});

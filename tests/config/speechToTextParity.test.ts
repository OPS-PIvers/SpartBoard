import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SPEECH_USAGE_SHARDS } from '@/config/speechToText';

describe('Speech to text usage shards', () => {
  it('splits the month across as many docs on the server as the admin panel adds up', () => {
    const source = readFileSync(
      resolve(__dirname, '../../functions/src/speechToText.ts'),
      'utf8'
    );
    const server = /export const SPEECH_USAGE_SHARDS = (\d+);/.exec(source);
    expect(server).not.toBeNull();
    expect(Number(server?.[1])).toBe(SPEECH_USAGE_SHARDS);
  });
});

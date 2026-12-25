import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = resolve(__dirname, '../.claude/workflows');

describe('workflow prompts', () => {
  it.each(readdirSync(dir).filter((f) => f.endsWith('.js')))(
    '%s does not ask agents to assign refs while rendering',
    (file) => {
      expect(readFileSync(join(dir, file), 'utf8')).not.toMatch(
        /refs? assigns? in (the )?render/i
      );
    }
  );
});

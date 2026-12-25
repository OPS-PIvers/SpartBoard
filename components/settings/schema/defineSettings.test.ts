import { describe, expect, it } from 'vitest';
import { defineSettings } from './defineSettings';

type Config = { showSeconds: boolean; themeColor: string };

describe('defineSettings', () => {
  it('rejects a key that is not on the config type at compile time', () => {
    const schema = defineSettings<Config>({
      groups: [
        {
          id: 'display',
          // @ts-expect-error "showSecond" is not a key of Config
          fields: [{ type: 'toggle', key: 'showSecond', label: 'showSeconds' }],
        },
      ],
    });
    expect(schema.groups).toHaveLength(1);
  });

  it('rejects a dotted key at compile time', () => {
    const schema = defineSettings<{ 'a.b': boolean }>({
      groups: [
        {
          id: 'display',
          // @ts-expect-error dotted keys are rejected by NoDots
          fields: [{ type: 'toggle', key: 'a.b', label: 'x' }],
        },
      ],
    });
    expect(schema.groups).toHaveLength(1);
  });
});

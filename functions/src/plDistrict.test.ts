import { describe, expect, it } from 'vitest';
import { buildingAdminScope } from './plDistrict';

const dbWith = (member: Record<string, unknown> | undefined) => ({
  doc: () => ({
    get: () =>
      Promise.resolve({
        exists: member !== undefined,
        get: (k: string) => member?.[k],
      }),
  }),
});

describe('building admin scope', () => {
  it("is a live building admin's buildings, legacy ids included", async () => {
    const scope = await buildingAdminScope(
      dbWith({
        roleId: 'building_admin',
        status: 'active',
        buildingIds: ['orono-high-school', 'schumann'],
      }) as never,
      'ba@x.org'
    );
    expect([...(scope ?? [])].sort()).toEqual([
      'high',
      'orono-high-school',
      'schumann',
      'schumann-elementary',
    ]);
  });

  it('is null for anyone else', async () => {
    for (const member of [
      undefined,
      { roleId: 'teacher', buildingIds: ['high'] },
      { roleId: 'building_admin', status: 'inactive', buildingIds: ['high'] },
      { roleId: 'building_admin', buildingIds: [] },
    ]) {
      expect(await buildingAdminScope(dbWith(member) as never, 'x@x.org')).toBe(
        null
      );
    }
  });
});

import { describe, expect, it } from 'vitest';
import { joinCodesAllowedForClassBuildings } from './anonymousJoinBuildings';

describe('joinCodesAllowedForClassBuildings', () => {
  it('allows every class when the permission names no buildings', () => {
    expect(joinCodesAllowedForClassBuildings(undefined, ['high'], [])).toBe(
      true
    );
    expect(joinCodesAllowedForClassBuildings([], ['high'], [])).toBe(true);
  });

  it('lets the class building win over the teacher’s selected buildings', () => {
    expect(
      joinCodesAllowedForClassBuildings(['middle'], ['high'], ['middle'])
    ).toBe(false);
    expect(
      joinCodesAllowedForClassBuildings(['middle'], ['middle'], ['high'])
    ).toBe(true);
  });

  it('matches legacy building ids on either side', () => {
    expect(
      joinCodesAllowedForClassBuildings(['orono-middle-school'], ['middle'], [])
    ).toBe(true);
    expect(
      joinCodesAllowedForClassBuildings(['middle'], ['orono-middle-school'], [])
    ).toBe(true);
  });

  it('uses the teacher’s buildings for a class with none, or no classes', () => {
    expect(joinCodesAllowedForClassBuildings(['high'], [null], ['high'])).toBe(
      true
    );
    expect(
      joinCodesAllowedForClassBuildings(['high'], [null], ['middle'])
    ).toBe(false);
    expect(joinCodesAllowedForClassBuildings(['high'], [], ['high'])).toBe(
      true
    );
  });

  it('allows a mixed session when any class’s building allows it', () => {
    expect(
      joinCodesAllowedForClassBuildings(['middle'], ['high', 'middle'], [])
    ).toBe(true);
  });
});

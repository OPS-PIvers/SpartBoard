import { describe, expect, it } from 'vitest';
import { isSectionVisible } from './sectionVisibility';

describe('isSectionVisible operatorOnly', () => {
  const s = { domainAdminOnly: true, operatorOnly: true };
  it("hides operator-only sections from another district's admin", () => {
    expect(isSectionVisible(s, 'domain_admin', true)).toBe(false);
  });
  it('keeps them for operator admins and super admins', () => {
    expect(isSectionVisible(s, 'domain_admin', false)).toBe(true);
    expect(isSectionVisible(s, 'super_admin', true)).toBe(true);
  });
});

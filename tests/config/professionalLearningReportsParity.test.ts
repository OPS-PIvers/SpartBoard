import { describe, expect, it } from 'vitest';
import * as client from '@/config/professionalLearningReports';
import * as server from '@/functions/src/plDistrictLogic';

describe('district report school years', () => {
  it('match on the client and the server', () => {
    expect(client.FIRST_SCHOOL_YEAR).toBe(server.FIRST_SCHOOL_YEAR);
    for (let h = 0; h < 24 * 400; h += 7) {
      const ms = Date.UTC(2026, 0, 1) + h * 3600_000;
      expect(client.schoolYearOf(ms)).toBe(server.schoolYearOf(ms));
    }
  });
});

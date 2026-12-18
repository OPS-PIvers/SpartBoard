import { describe, it, expect } from 'vitest';
import i18n from '@/i18n';
import { applyStaffCopy } from '@/hooks/useStaffCopy';

describe('applyStaffCopy', () => {
  it('swaps student wording for staff wording once', async () => {
    await i18n.changeLanguage('en');
    expect(i18n.t('quizStudent.common.responseSubmitted')).toMatch(/teacher/);
    expect(applyStaffCopy('en')).toBe(true);
    expect(i18n.t('quizStudent.common.responseSubmitted')).toBe(
      'Response submitted.'
    );
    expect(applyStaffCopy('en')).toBe(false);
  });
});

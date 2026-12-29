import { describe, expect, it } from 'vitest';
import i18n from '@/i18n';

const text = (key: string, count: number): string =>
  i18n.t(key, {
    count,
    percent: 5,
    roster: 'Hour 1',
    name: 'Hour 1',
    lng: 'en',
  });

describe('counted text reads right for one', () => {
  it.each([
    ['assignTargeting.noSignInCount', '1 student has'],
    ['quizStudent.password.wait', '1 minute.'],
    ['plcDashboard.assessmentList.students', '1 student'],
    ['plcDashboard.assessmentList.questionCount', '1 question'],
    ['plcDashboard.assessmentDetail.bandCount', '1 student ·'],
    ['plcDashboard.assessmentDetail.scoredStudents', '1 student scored'],
    ['widgetSettings.nextUp.importConfirm', '1 student from'],
    ['widgetSettings.nextUp.importedStudents', '1 student.'],
    ['widgetSettings.poll.importedStudents', '1 student!'],
    ['toasts.classLink.allAlreadyPresent', '1 student already'],
  ])('%s', (key, one) => {
    expect(text(key, 1)).toContain(one);
    expect(text(key, 2)).toMatch(/\b2 (students|questions|minutes)\b/);
  });
});

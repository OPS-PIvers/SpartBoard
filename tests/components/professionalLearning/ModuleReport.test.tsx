import { describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { ModuleReport } from '@/components/professionalLearning/manage/ModuleReport';
import type { ModuleReport as Report } from '@/config/professionalLearningReports';

const render = (ui: ReactElement) =>
  rtlRender(
    <AuthContext.Provider
      value={
        {
          ensureGoogleScope: mocks.scope,
          canAccessFeature: (id: string) => mocks.features.has(id),
        } as never
      }
    >
      {ui}
    </AuthContext.Provider>
  );

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  sheet: vi.fn(),
  scope: vi.fn(),
  features: new Set(['pl-reminder-emails']),
}));
vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  loadModuleReport: mocks.load,
  grantAttempt: vi.fn(),
  remindNotFinished: vi.fn(),
}));
vi.mock('@/utils/reportSheet', () => ({ createReportSheet: mocks.sheet }));

const REPORT: Report = {
  assigned: { people: 12, finished: 7, inProgress: 3, notStarted: 2 },
  others: { finished: 1, inProgress: 0 },
  minGroup: 5,
  stuck: 0,
  parts: [
    {
      partId: 'p1',
      title: 'Signs check',
      kind: 'quiz',
      hidden: false,
      finished: 8,
      average: 84,
      bands: [{ label: '80-100', count: 6 }],
      questions: [{ number: 1, text: 'Which signs?', percentCorrect: 75 }],
    },
    {
      partId: 'p2',
      title: 'Video',
      kind: 'video-activity',
      hidden: true,
      finished: 0,
      average: null,
      bands: [],
      questions: [],
    },
  ],
};

describe('ModuleReport', () => {
  it('shows counts and group results, then exports a sheet', async () => {
    mocks.load.mockResolvedValue(REPORT);
    mocks.scope.mockResolvedValue('token');
    mocks.sheet.mockResolvedValue('https://docs.google.com/spreadsheets/d/x');
    render(<ModuleReport module={{ id: 'm1', title: 'Circles' }} />);
    expect(await screen.findByText('Not started')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('84%')).toBeTruthy();
    expect(screen.getByText('75% correct')).toBeTruthy();
    expect(screen.getByText('Results show once 5 people finish.')).toBeTruthy();
    expect(screen.getByText('Without an assignment')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export to Sheets' }));
    expect(
      (await screen.findByRole('link', { name: /Open sheet/ })).getAttribute(
        'href'
      )
    ).toBe('https://docs.google.com/spreadsheets/d/x');
    expect(mocks.sheet.mock.calls[0][1]).toBe('Circles report');
  });

  it('shows a Feedback form as one average per statement', async () => {
    mocks.load.mockResolvedValue({
      ...REPORT,
      parts: [
        {
          partId: 'fb',
          title: '',
          kind: 'feedback',
          hidden: false,
          finished: 9,
          average: null,
          bands: [],
          questions: [],
          statements: [
            { text: 'Useful', average: 4.3 },
            { text: 'Good pace', average: null },
          ],
        },
      ],
    });
    render(<ModuleReport module={{ id: 'm1', title: 'Circles' }} />);
    expect(await screen.findByText('Feedback form')).toBeTruthy();
    expect(screen.getByText('4.3 of 5')).toBeTruthy();
    expect(screen.getByText('Shown once 5 people answer')).toBeTruthy();
    expect(screen.queryByText('Not scored')).toBeNull();
  });

  it('counts people out of attempts and gives one person another', async () => {
    mocks.load.mockResolvedValue({ ...REPORT, stuck: 2 });
    const grant = vi.fn().mockResolvedValue(1);
    render(
      <ModuleReport module={{ id: 'm1', title: 'Circles' }} grant={grant} />
    );
    expect(await screen.findByText('Out of attempts')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'pat@x.org' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Give another attempt' })
    );
    expect(
      await screen.findByText('pat@x.org has another attempt.')
    ).toBeTruthy();
    expect(grant).toHaveBeenCalledWith('m1', 'pat@x.org');
  });

  it('shows why an attempt could not be given', async () => {
    mocks.load.mockResolvedValue({ ...REPORT, stuck: 1 });
    const grant = vi
      .fn()
      .mockRejectedValue(
        new Error('This person still has attempts left on this module.')
      );
    render(
      <ModuleReport module={{ id: 'm1', title: 'Circles' }} grant={grant} />
    );
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'pat@x.org' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Give another attempt' })
    );
    expect(
      await screen.findByText(
        'This person still has attempts left on this module.'
      )
    ).toBeTruthy();
  });

  it('emails a reminder to staff who have not finished', async () => {
    mocks.load.mockResolvedValue(REPORT);
    const remind = vi
      .fn()
      .mockResolvedValueOnce({ sent: 4, open: 5 })
      .mockResolvedValueOnce({ sent: 0, open: 5 });
    render(
      <ModuleReport module={{ id: 'm1', title: 'Circles' }} remind={remind} />
    );
    expect(await screen.findByText('Not finished')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Email a reminder' }));
    expect(await screen.findByText('Reminder sent to 4 people.')).toBeTruthy();
    expect(remind).toHaveBeenCalledWith('m1');
    fireEvent.click(screen.getByRole('button', { name: 'Email a reminder' }));
    expect(
      await screen.findByText(
        'Everyone who hasn’t finished got a reminder today.'
      )
    ).toBeTruthy();
  });

  it.each([
    [{ sent: 0, open: 1 }, /^1 of \d+ people got a reminder today\./],
    [
      { sent: 0, open: 0 },
      /^The people who haven’t finished can’t get reminder emails yet\.$/,
    ],
  ])('says who a repeat reminder could not reach: %j', async (result, text) => {
    mocks.load.mockResolvedValue(REPORT);
    render(
      <ModuleReport
        module={{ id: 'm1', title: 'Circles' }}
        remind={() => Promise.resolve(result)}
      />
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Email a reminder' })
    );
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it('hides reminders when every assigned person has finished', async () => {
    mocks.load.mockResolvedValue({
      ...REPORT,
      assigned: { people: 3, finished: 3, inProgress: 0, notStarted: 0 },
    });
    render(<ModuleReport module={{ id: 'm1', title: 'Circles' }} />);
    await screen.findByText('Not started');
    expect(
      screen.queryByRole('button', { name: 'Email a reminder' })
    ).toBeNull();
  });

  it('hides reminders when reminder emails are off', async () => {
    mocks.load.mockResolvedValue(REPORT);
    mocks.features.delete('pl-reminder-emails');
    try {
      render(<ModuleReport module={{ id: 'm1', title: 'Circles' }} />);
      await screen.findByText('Not started');
      expect(screen.queryByText('Not finished')).toBeNull();
    } finally {
      mocks.features.add('pl-reminder-emails');
    }
  });

  it('hides the attempts card when nobody is out of attempts', async () => {
    mocks.load.mockResolvedValue(REPORT);
    render(<ModuleReport module={{ id: 'm1', title: 'Circles' }} />);
    await screen.findByText('Not started');
    expect(screen.queryByText('Out of attempts')).toBeNull();
  });

  it('says when the report fails', async () => {
    mocks.load.mockRejectedValue(new Error('boom'));
    render(<ModuleReport module={{ id: 'm1', title: '' }} />);
    expect(
      await screen.findByText("The report couldn't load. Try again.")
    ).toBeTruthy();
  });
});

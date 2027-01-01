import { describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import { ModuleView } from '@/components/professionalLearning/learn/ModuleView';
import { newModule } from '@/config/professionalLearningModules';
import { parseProgress } from '@/config/professionalLearningDelivery';
import {
  PL_CONTINUE_MESSAGE,
  PL_FRAME_READY_MESSAGE,
} from '@/config/professionalLearning';

const { completePart, freshStartPart, openModule, watchPartSessions } =
  vi.hoisted(() => ({
    completePart: vi.fn(() => Promise.resolve('in-progress')),
    freshStartPart: vi.fn(() => Promise.resolve(true)),
    openModule: vi.fn(() => Promise.resolve('in-progress')),
    watchPartSessions: vi.fn(
      (_id: string, onChange: (m: Map<string, unknown>) => void) => {
        onChange(
          new Map([
            [
              'quiz',
              {
                kind: 'quiz',
                itemId: 'q1',
                sessionId: 's1',
                variant: '',
                code: 'ABC123',
              },
            ],
            [
              'tour',
              {
                kind: 'guided-learning',
                itemId: 'g1',
                sessionId: 'g-s1',
                variant: '',
                code: null,
              },
            ],
          ])
        );
        return () => undefined;
      }
    ),
  }));
const { uploadFile } = vi.hoisted(() => ({
  uploadFile: vi.fn(),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ connectGoogleDrive: vi.fn() }),
}));
vi.mock('@/hooks/useGoogleDrive', () => {
  const driveService = {
    uploadFile,
    makePublic: vi.fn(),
    deleteFile: vi.fn(),
  };
  return { useGoogleDrive: () => ({ driveService }) };
});
vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  completePart,
  freshStartPart,
  openModule,
  watchPartSessions,
}));

const module = {
  ...newModule('m1', 'a@orono.k12.mn.us', 'A', 1),
  title: 'Data privacy',
  status: 'published' as const,
  parts: [
    {
      id: 'read',
      kind: 'link' as const,
      title: 'Read the policy',
      url: 'https://example.org',
      requirement: { kind: 'view' as const },
    },
    {
      id: 'think',
      kind: 'reflection' as const,
      title: 'Reflect',
      prompt: 'What changes for you?',
      requirement: { kind: 'submit' as const },
    },
  ],
};

const pick = (name: RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));

describe('ModuleView', () => {
  it('says the work is saved while the minimum time holds the module', () => {
    render(
      <ModuleView
        module={{ ...module, minMinutes: 30 }}
        progress={parseProgress('m1', {
          parts: { read: { at: 5 }, think: { at: 6 } },
          completesAt: 12 * 60_000,
        })}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByRole('heading', { name: 'Your work is saved' })
    ).toBeTruthy();
    expect(
      screen.getByText(
        'This module has a minimum time of 30 minutes. Open this module again in 12 minutes to finish.'
      )
    ).toBeTruthy();
    expect(screen.queryByText('You finished this module')).toBeNull();
  });

  it('keeps the waiting message once the countdown reaches zero', () => {
    render(
      <ModuleView
        module={{ ...module, minMinutes: 30 }}
        progress={parseProgress('m1', {
          parts: { read: { at: 5 }, think: { at: 6 } },
          completesAt: 10,
        })}
        dueAt={null}
        now={20}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByText(
        'This module has a minimum time of 30 minutes. Open this module again to finish.'
      )
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Continue/ })).toBeTruthy();
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull();
  });

  it('tells the server the module opened so its time on task starts', () => {
    openModule.mockClear();
    const { unmount } = render(
      <ModuleView
        module={module}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(openModule).toHaveBeenCalledWith('m1');
    unmount();
    openModule.mockClear();
    render(
      <ModuleView
        module={module}
        progress={parseProgress('m1', {
          state: 'completed',
          parts: { read: { at: 5 }, think: { at: 6 } },
          completedAt: 6,
        })}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(openModule).not.toHaveBeenCalled();
  });

  it('starts on the Overview and locks the Part behind the first', () => {
    render(
      <ModuleView
        module={module}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByRole('heading', { name: 'Data privacy' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Part 2: Reflect/ })
    ).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(screen.getByText('Open the link to finish.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open link' })).toBeTruthy();
  });

  it("shows each Part's requirement in the rail, and Done once it is done", () => {
    const { unmount } = render(
      <ModuleView
        module={module}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    const rail = screen.getByRole('navigation', { name: 'Parts' });
    expect(rail.textContent).toContain('Open the link');
    expect(rail.textContent).toContain('Submit your reflection');
    unmount();
    render(
      <ModuleView
        module={module}
        progress={parseProgress('m1', { parts: { read: { at: 5 } } })}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    const after = screen.getByRole('navigation', { name: 'Parts' });
    expect(after.textContent).not.toContain('Open the link');
    expect(after.textContent).toContain('Done');
  });

  it('opens on the next Part once one is done, with Next part on the done one', () => {
    render(
      <ModuleView
        module={module}
        progress={parseProgress('m1', { parts: { read: { at: 5 } } })}
        dueAt={0}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('What changes for you?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit' })).toBeTruthy();
    pick(/Part 1: Read the policy/);
    fireEvent.click(screen.getByRole('button', { name: /Next part/ }));
    expect(screen.getByText('Submit your reflection to finish.')).toBeTruthy();
    pick(/^Overview/);
    expect(screen.getByText('Overdue')).toBeTruthy();
  });

  it('submits a Feedback form once every statement is rated', async () => {
    completePart.mockResolvedValueOnce('in-progress');
    render(
      <ModuleView
        module={{
          ...module,
          parts: [
            {
              id: 'fb',
              kind: 'feedback' as const,
              title: 'Your feedback',
              statements: [
                { id: 's1', text: 'Useful' },
                { id: 's2', text: 'Good pace' },
              ],
              requirement: { kind: 'submit' as const },
            },
          ],
        }}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    pick(/Part 1: Your feedback/);
    expect(screen.getByText('Reports show averages only.')).toBeTruthy();
    const submit = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Submit',
    });
    const rate = (statement: string, n: string) =>
      fireEvent.click(
        within(screen.getByRole('radiogroup', { name: statement })).getByRole(
          'radio',
          { name: n }
        )
      );
    rate('Useful', '5');
    expect(submit.disabled).toBe(true);
    rate('Good pace', '3');
    expect(submit.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(submit);
      await Promise.resolve();
    });
    expect(completePart).toHaveBeenCalledWith('m1', 'fb', {
      ratings: { s1: 5, s2: 3 },
    });
  });

  it('plays a quiz Part in the page and checks the work when its Continue fires', () => {
    const quizModule = {
      ...module,
      parts: [
        {
          id: 'quiz',
          kind: 'quiz' as const,
          title: 'Privacy check',
          itemId: 'q1',
          requirement: { kind: 'score' as const, minPercent: 80 },
        },
      ],
    };
    render(
      <ModuleView
        module={quizModule}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    pick(/Part 1: Privacy check/);
    expect(
      screen.getByText('Score 80% or higher on this Quiz to finish.')
    ).toBeTruthy();
    const frame = screen.getByTitle('Privacy check');
    expect(frame.getAttribute('src')).toBe(
      `${window.location.origin}/quiz?code=ABC123`
    );
    expect(frame.className).toContain('invisible');
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: PL_FRAME_READY_MESSAGE },
          origin: window.location.origin,
          source: (frame as HTMLIFrameElement).contentWindow,
        })
      );
    });
    expect(frame.className).not.toContain('invisible');
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull();
    expect(completePart).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: PL_CONTINUE_MESSAGE },
          origin: window.location.origin,
          source: window,
        })
      );
    });
    expect(completePart).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: PL_CONTINUE_MESSAGE },
          origin: window.location.origin,
          source: (frame as HTMLIFrameElement).contentWindow,
        })
      );
    });
    expect(completePart).toHaveBeenCalledWith('m1', 'quiz', undefined);
  });

  it('opens the activity again after a Continue below the passing score', async () => {
    completePart.mockRejectedValueOnce(
      Object.assign(new Error('Your score was 33%. Take it again.'), {
        code: 'functions/failed-precondition',
        details: { takeAgain: true },
      })
    );
    render(
      <ModuleView
        module={{
          ...module,
          parts: [
            {
              id: 'quiz',
              kind: 'quiz' as const,
              title: 'Privacy check',
              itemId: 'q1',
              requirement: { kind: 'score' as const, minPercent: 80 },
            },
          ],
        }}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    pick(/Part 1: Privacy check/);
    const frame = screen.getByTitle<HTMLIFrameElement>('Privacy check');
    const post = (type: string, from: HTMLIFrameElement) =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { type },
            origin: window.location.origin,
            source: from.contentWindow,
          })
        );
      });
    post(PL_CONTINUE_MESSAGE, frame);
    await screen.findByText('Your score was 33%. Take it again.');
    const reopened = screen.getByTitle<HTMLIFrameElement>('Privacy check');
    expect(reopened).not.toBe(frame);
    expect(reopened.getAttribute('src')).toBe(
      `${window.location.origin}/quiz?code=ABC123`
    );
    post(PL_FRAME_READY_MESSAGE, reopened);
    expect(reopened.className).not.toContain('invisible');
  });

  it.each([
    ['passes', undefined],
    ['waits for a grade', 'functions/failed-precondition'],
    ['fails to save', 'functions/unavailable'],
  ])('leaves the activity alone after a Continue that %s', async (_, code) => {
    if (code)
      completePart.mockRejectedValueOnce(
        Object.assign(new Error('Not yet.'), { code })
      );
    render(
      <ModuleView
        module={{
          ...module,
          parts: [
            {
              id: 'quiz',
              kind: 'quiz' as const,
              title: 'Privacy check',
              itemId: 'q1',
              requirement: { kind: 'score' as const, minPercent: 80 },
            },
          ],
        }}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    pick(/Part 1: Privacy check/);
    const frame = screen.getByTitle<HTMLIFrameElement>('Privacy check');
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: PL_CONTINUE_MESSAGE },
          origin: window.location.origin,
          source: frame.contentWindow,
        })
      );
      await Promise.resolve();
    });
    expect(completePart).toHaveBeenCalledWith('m1', 'quiz', undefined);
    expect(screen.getByTitle('Privacy check')).toBe(frame);
  });

  it('says an activity Part is not ready when it has no session', () => {
    const videoModule = {
      ...module,
      parts: [
        {
          id: 'video',
          kind: 'video-activity' as const,
          title: 'Watch',
          itemId: 'v1',
          requirement: { kind: 'view' as const },
        },
      ],
    };
    render(
      <ModuleView
        module={videoModule}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    pick(/Part 1: Watch/);
    expect(screen.queryByTitle('Watch')).toBeNull();
    expect(screen.getByText("This part isn't available yet.")).toBeTruthy();
  });

  it('checks in to an Event before an earlier Part is done, then asks for the check-out code', async () => {
    window.history.replaceState(null, '', '/learning?module=m1&code=abc234');
    const withEvent = {
      ...module,
      parts: [
        ...module.parts,
        {
          id: 'pd',
          kind: 'event' as const,
          title: 'Workshop',
          prompt: 'Oct 14, media center',
          requirement: { kind: 'submit' as const },
        },
      ],
    };
    const { rerender } = render(
      <ModuleView
        module={withEvent}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    pick(/Part 3: Workshop/);
    expect(screen.getByText('Oct 14, media center')).toBeTruthy();
    expect(screen.getByLabelText('Check-in code')).toHaveProperty(
      'value',
      'abc234'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
    await waitFor(() =>
      expect(completePart).toHaveBeenCalledWith('m1', 'pd', { code: 'abc234' })
    );
    rerender(
      <ModuleView
        module={withEvent}
        progress={{
          moduleId: 'm1',
          state: 'in-progress',
          parts: {},
          checkedIn: { pd: Date.UTC(2026, 9, 14, 20, 30) },
          startedAt: 1,
          completedAt: null,
        }}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Check out' })).toBeTruthy();
    expect(screen.getByText(/^Checked in at/)).toBeTruthy();
    window.history.replaceState(null, '', '/');
  });

  it('counts attempts on a capped quiz Part and says who to ask when they run out', () => {
    const HOUR = 3600_000;
    const capped = {
      ...module,
      ownerName: 'Pat Lee',
      parts: [
        {
          id: 'quiz',
          kind: 'quiz' as const,
          title: 'Privacy check',
          itemId: 'q1',
          requirement: {
            kind: 'score' as const,
            minPercent: 80,
            maxAttempts: 3,
            waitHours: 24,
          },
        },
      ],
    };
    const now = 100 * HOUR;
    const { rerender } = render(
      <ModuleView
        module={capped}
        progress={parseProgress('m1', {
          attempts: { quiz: { used: 1, failedAt: now - 2 * HOUR, extra: 0 } },
        })}
        dueAt={null}
        now={now}
        onClose={vi.fn()}
      />
    );
    pick(/Part 1: Privacy check/);
    expect(
      screen.getByText(/^Attempt 2 of 3\. Your next attempt opens/)
    ).toBeTruthy();
    rerender(
      <ModuleView
        module={capped}
        progress={parseProgress('m1', {
          attempts: { quiz: { used: 3, failedAt: now - 30 * HOUR, extra: 0 } },
        })}
        dueAt={null}
        now={now}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByText(
        'You have used all 3 attempts. Ask Pat Lee for another attempt.'
      )
    ).toBeTruthy();
    expect(screen.queryByTitle('Privacy check')).toBeNull();
  });

  it('opens the finish screen when the last Part is done', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <ModuleView
        module={module}
        progress={parseProgress('m1', { parts: { read: { at: 5 } } })}
        dueAt={null}
        now={1}
        onClose={onClose}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Finish, locked' })
    ).toHaveProperty('disabled', true);
    rerender(
      <ModuleView
        module={module}
        progress={parseProgress('m1', {
          state: 'completed',
          completedAt: 9,
          parts: { read: { at: 5 }, think: { at: 9, text: 'More care' } },
        })}
        dueAt={null}
        now={1}
        onClose={onClose}
      />
    );
    expect(
      screen.getByRole('heading', { name: 'You finished this module' })
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Continue/ }));
    expect(onClose).toHaveBeenCalled();
    pick(/Part 2: Reflect/);
    fireEvent.click(screen.getAllByRole('button', { name: /^Finish$/ })[1]);
    expect(
      screen.getByRole('heading', { name: 'You finished this module' })
    ).toBeTruthy();
  });

  describe('a Guided Learning Part in a repeat cycle', () => {
    const glModule = {
      ...module,
      parts: [
        {
          id: 'tour',
          kind: 'guided-learning' as const,
          title: 'Privacy tour',
          itemId: 'g1',
          requirement: { kind: 'submit' as const },
        },
      ],
    };
    const show = (repeatCycle: boolean) => {
      render(
        <ModuleView
          module={glModule}
          progress={undefined}
          repeatCycle={repeatCycle}
          dueAt={null}
          now={1}
          onClose={vi.fn()}
        />
      );
      pick(/Part 1: Privacy tour/);
    };

    it('clears the last cycle’s response before the activity loads', async () => {
      freshStartPart.mockClear();
      let finish: (reset: boolean) => void = () => undefined;
      freshStartPart.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            finish = resolve;
          })
      );
      show(true);
      expect(freshStartPart).toHaveBeenCalledWith('m1', 'tour');
      expect(screen.queryByTitle('Privacy tour')).toBeNull();
      expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
      await act(async () => {
        finish(true);
        await Promise.resolve();
      });
      await waitFor(() =>
        expect(screen.getByTitle('Privacy tour').getAttribute('src')).toBe(
          `${window.location.origin}/guided-learning/g-s1`
        )
      );
    });

    it('tries the fresh start once more, then loads the activity anyway', async () => {
      freshStartPart.mockClear();
      const quiet = vi
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      freshStartPart
        .mockImplementationOnce(() => Promise.reject(new Error('offline')))
        .mockImplementationOnce(() => Promise.reject(new Error('offline')));
      show(true);
      await waitFor(() =>
        expect(screen.getByTitle('Privacy tour')).toBeTruthy()
      );
      expect(freshStartPart).toHaveBeenCalledTimes(2);
      quiet.mockRestore();
    });

    it('stops after the retry when it works the second time', async () => {
      freshStartPart.mockClear();
      freshStartPart.mockImplementationOnce(() =>
        Promise.reject(new Error('offline'))
      );
      show(true);
      await waitFor(() =>
        expect(screen.getByTitle('Privacy tour')).toBeTruthy()
      );
      expect(freshStartPart).toHaveBeenCalledTimes(2);
    });

    it('starts fresh only once while the Part stays open', async () => {
      freshStartPart.mockClear();
      const view = render(
        <ModuleView
          module={glModule}
          progress={undefined}
          repeatCycle
          dueAt={null}
          now={1}
          onClose={vi.fn()}
        />
      );
      pick(/Part 1: Privacy tour/);
      await waitFor(() =>
        expect(screen.getByTitle('Privacy tour')).toBeTruthy()
      );
      view.rerender(
        <ModuleView
          module={glModule}
          progress={undefined}
          repeatCycle
          dueAt={null}
          now={2}
          onClose={vi.fn()}
        />
      );
      expect(screen.getByTitle('Privacy tour')).toBeTruthy();
      expect(freshStartPart).toHaveBeenCalledTimes(1);
    });

    it('loads the activity straight away on a first cycle', () => {
      freshStartPart.mockClear();
      show(false);
      expect(freshStartPart).not.toHaveBeenCalled();
      expect(screen.getByTitle('Privacy tour')).toBeTruthy();
    });
  });
});

describe('ModuleView Upload Part', () => {
  const upload = {
    ...module,
    parts: [
      {
        id: 'cert',
        kind: 'upload' as const,
        title: 'CPR card',
        requirement: { kind: 'submit' as const },
      },
    ],
  };
  const view = (progress?: ReturnType<typeof parseProgress>) => (
    <ModuleView
      module={upload}
      progress={progress}
      dueAt={null}
      now={1}
      onClose={vi.fn()}
    />
  );
  const choose = (file: File) =>
    fireEvent.change(
      screen.getByLabelText('Upload file', { selector: 'input' }),
      { target: { files: [file] } }
    );
  const cert = () => new File(['abc'], 'cert.pdf');
  const open = () => {
    uploadFile.mockReset();
    uploadFile.mockResolvedValue({ id: 'drive-file-1' });
    completePart.mockReset();
    completePart.mockResolvedValue('completed');
    const rendered = render(view());
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    return rendered;
  };

  it('saves the file privately, then shows the link once done', async () => {
    const { rerender } = open();
    const file = cert();
    choose(file);
    const saved = { id: 'drive-file-1', name: 'cert.pdf', size: 3 };
    await waitFor(() =>
      expect(completePart).toHaveBeenCalledWith('m1', 'cert', { file: saved })
    );
    expect(uploadFile).toHaveBeenCalledWith(
      file,
      'cert.pdf',
      'Assets/ProfessionalLearning'
    );
    rerender(
      view(parseProgress('m1', { parts: { cert: { at: 5, file: saved } } }))
    );
    fireEvent.click(screen.getByRole('button', { name: /Part 1: CPR card/ }));
    expect(
      screen.getByRole('link', { name: 'cert.pdf' }).getAttribute('href')
    ).toContain('drive-file-1');
    expect(screen.queryByRole('button', { name: 'Upload file' })).toBeNull();
  });

  it('keeps the upload label while saving, then stops the spinner', async () => {
    open();
    let done: (state: string) => void = () => undefined;
    completePart.mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      })
    );
    choose(cert());
    await waitFor(() => expect(completePart).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /Upload file/ })).toHaveProperty(
      'disabled',
      true
    );
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
    await act(async () => {
      done('completed');
      await Promise.resolve();
    });
    expect(screen.getByRole('link', { name: 'cert.pdf' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Upload file/ })).toBeNull();
  });

  it('retries only the save after it fails', async () => {
    open();
    completePart.mockRejectedValueOnce(new Error('offline'));
    choose(cert());
    expect((await screen.findByRole('alert')).textContent).toBe(
      "That part couldn't be saved. Try again."
    );
    pick(/^Try again/);
    await waitFor(() => expect(completePart).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(uploadFile).toHaveBeenCalledTimes(1);
  });

  it('keeps an upload in progress when the learner leaves the Part', async () => {
    open();
    let fail: (e: Error) => void = () => undefined;
    uploadFile.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      })
    );
    choose(cert());
    pick(/^Overview/);
    pick(/Part 1: CPR card/);
    const button = screen.getByRole('button', { name: /Upload file/ });
    expect(button).toHaveProperty('disabled', true);
    choose(cert());
    expect(uploadFile).toHaveBeenCalledTimes(1);
    pick(/^Overview/);
    await act(async () => {
      fail(new Error('offline'));
      await Promise.resolve();
    });
    pick(/Part 1: CPR card/);
    expect((await screen.findByRole('alert')).textContent).toBe(
      "That file couldn't be uploaded. Try again."
    );
    expect(completePart).not.toHaveBeenCalled();
  });
});

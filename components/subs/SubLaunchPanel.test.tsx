import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const launch = vi.fn();
const reset = vi.fn();
let state: {
  status: string;
  result: { sessionId: string; code: string } | null;
  live?: boolean;
  error: string | null;
} = { status: 'idle', result: null, error: null };
vi.mock('@/hooks/useSubLaunch', () => ({
  useSubLaunch: () => ({ ...state, launch, reset }),
}));

const control = vi.fn((_action: string) => Promise.resolve(null));
let runState = {
  state: 'active' as string,
  busy: false,
  error: null as string | null,
};
vi.mock('@/hooks/useSubControl', () => ({
  useSubControl: () => ({ ...runState, control }),
}));

let enabled = true;
vi.mock('@/hooks/useSubLaunchAsTeacherSettings', () => ({
  useSubLaunchAsTeacherSettings: () => ({ enabled }),
}));

import { SubLaunchPanel, type SubLaunchLiveOption } from './SubLaunchPanel';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { subShareContextValue } from '@/tests/helpers/subShareContext';
import type { SubstituteShareRoster } from '@/types';

const roster = (id: string, name: string) => ({
  id,
  name,
  driveFileId: `d-${id}`,
});

const show = (
  rosters: SubstituteShareRoster[],
  itemId: string | null = 'q-1'
) =>
  render(
    <SubShareContentContext.Provider value={subShareContextValue({ rosters })}>
      <SubLaunchPanel kind="quiz" widgetId="w1" itemId={itemId} label="quiz" />
    </SubShareContentContext.Provider>
  );

beforeEach(() => {
  vi.clearAllMocks();
  enabled = true;
  state = { status: 'idle', result: null, live: false, error: null };
  runState = { state: 'active', busy: false, error: null };
});

const launched = (code?: string) => {
  state = {
    status: 'launched',
    result: { sessionId: 's1', code } as { sessionId: string; code: string },
    live: false,
    error: null,
  };
};

describe('SubLaunchPanel', () => {
  it('is absent while the org switch is off', () => {
    enabled = false;
    show([roster('r1', 'Period 3')]);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('is absent when the teacher shared no class', () => {
    show([]);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('is absent when the widget has no activity open', () => {
    show([roster('r1', 'Period 3')], null);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('starts one shared class in a single press', async () => {
    show([roster('r1', 'Period 3')]);

    await userEvent.click(
      screen.getByRole('button', { name: /Start quiz with Period 3/ })
    );

    expect(launch).toHaveBeenCalledWith(['r1']);
  });

  it('asks which class when the share carries several', async () => {
    show([roster('r1', 'Period 3'), roster('r2', 'Period 5')]);

    await userEvent.click(screen.getByRole('button', { name: 'Start quiz' }));
    expect(launch).not.toHaveBeenCalled();
    expect(screen.getByText('Which class?')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Period 5' }));
    expect(launch).toHaveBeenCalledWith(['r2']);
  });

  it('lets the sub back out of the class list', async () => {
    show([roster('r1', 'Period 3'), roster('r2', 'Period 5')]);

    await userEvent.click(screen.getByRole('button', { name: 'Start quiz' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByText('Which class?')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start quiz' })).toBeVisible();
    expect(launch).not.toHaveBeenCalled();
  });

  it('says what is happening while the run is starting', () => {
    state = { status: 'launching', result: null, live: false, error: null };
    show([roster('r1', 'Period 3')]);

    expect(screen.getByText('Starting quiz…')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('becomes the join code to read to the class', () => {
    state = {
      status: 'launched',
      result: { sessionId: 's1', code: 'AB12CD' },
      error: null,
    };
    show([roster('r1', 'Period 3')]);

    expect(screen.getByText('AB12CD')).toBeInTheDocument();
    expect(screen.getByText(/Students join with this code/)).toBeVisible();
  });

  it('says the run belongs to the teacher', () => {
    state = {
      status: 'launched',
      result: { sessionId: 's1', code: 'AB12CD' },
      error: null,
    };
    show([roster('r1', 'Period 3')]);

    expect(
      screen.getByText(/Runs in the teacher's account/)
    ).toBeInTheDocument();
  });

  it('says where students find a run that has no code', () => {
    state = {
      status: 'launched',
      result: { sessionId: 's1' } as { sessionId: string; code: string },
      error: null,
    };
    show([roster('r1', 'Period 3')]);

    expect(screen.getByText('Started')).toBeInTheDocument();
    expect(
      screen.getByText(/Students find it in their assignments/)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Students join with this code/)
    ).not.toBeInTheDocument();
  });

  it('shows the refusal and a way back to the button', async () => {
    state = { status: 'error', result: null, error: 'This share has expired.' };
    show([roster('r1', 'Period 3')]);

    expect(screen.getByText('This share has expired.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(reset).toHaveBeenCalled();
  });
});

describe('SubLaunchPanel — controlling the run', () => {
  it('offers pause and end on a started quiz', async () => {
    launched('AB12CD');
    show([roster('r1', 'Period 3')]);

    await userEvent.click(screen.getByRole('button', { name: 'Pause' }));

    expect(control).toHaveBeenCalledWith('pause');
  });

  it('says what paused means, not just that it is paused', () => {
    launched('AB12CD');
    runState = { state: 'paused', busy: false, error: null };
    show([roster('r1', 'Period 3')]);

    expect(
      screen.getByText(/Students cannot answer until you start it again/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Start quiz again' })
    ).toBeVisible();
  });

  it('ends only on a second press', async () => {
    launched('AB12CD');
    show([roster('r1', 'Period 3')]);

    await userEvent.click(screen.getByRole('button', { name: 'End quiz' }));
    expect(control).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'End it now' }));
    expect(control).toHaveBeenCalledWith('end');
  });

  it('lets the sub back out of ending it', async () => {
    launched('AB12CD');
    show([roster('r1', 'Period 3')]);

    await userEvent.click(screen.getByRole('button', { name: 'End quiz' }));
    await userEvent.click(screen.getByRole('button', { name: 'Keep going' }));

    expect(control).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'End quiz' })).toBeVisible();
  });

  it('says the run is over, and offers nothing more', () => {
    launched('AB12CD');
    runState = { state: 'ended', busy: false, error: null };
    show([roster('r1', 'Period 3')]);

    expect(
      screen.getByText(/Your teacher has whatever the class finished/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows what the callable said when it refuses', () => {
    launched('AB12CD');
    runState = {
      state: 'active',
      busy: false,
      error: 'That share has expired.',
    };
    show([roster('r1', 'Period 3')]);

    expect(screen.getByText('That share has expired.')).toBeInTheDocument();
  });

  it('offers end but not pause on a video activity', () => {
    launched();
    render(
      <SubShareContentContext.Provider
        value={subShareContextValue({ rosters: [roster('r1', 'Period 3')] })}
      >
        <SubLaunchPanel
          kind="videoActivity"
          widgetId="w1"
          itemId="va-1"
          label="video activity"
        />
      </SubShareContentContext.Provider>
    );

    expect(
      screen.getByRole('button', { name: 'End video activity' })
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Pause' })
    ).not.toBeInTheDocument();
  });

  describe('live video activity', () => {
    const showVa = (
      rosters: SubstituteShareRoster[],
      live?: Partial<SubLaunchLiveOption>
    ) =>
      render(
        <SubShareContentContext.Provider
          value={subShareContextValue({ rosters })}
        >
          <SubLaunchPanel
            kind="videoActivity"
            widgetId="w1"
            itemId="va-1"
            label="video activity"
            live={
              live
                ? {
                    allowed: true,
                    openSessionId: null,
                    onOpen: vi.fn(),
                    onEnded: vi.fn(),
                    ...live,
                  }
                : undefined
            }
          />
        </SubShareContentContext.Provider>
      );

    it('hides Start live when the teacher does not have live launch', () => {
      showVa([roster('r1', 'Period 3')], { allowed: false });
      expect(
        screen.queryByRole('button', { name: /Start live/ })
      ).not.toBeInTheDocument();
    });

    it('hides Start live when the widget cannot show the player', () => {
      showVa([roster('r1', 'Period 3')]);
      expect(
        screen.queryByRole('button', { name: /Start live/ })
      ).not.toBeInTheDocument();
    });

    it('starts live for one class and opens the player', async () => {
      launch.mockResolvedValueOnce({ sessionId: 'live-1' });
      const onOpen = vi.fn();
      showVa([roster('r1', 'Period 3')], { onOpen });

      await userEvent.click(
        screen.getByRole('button', { name: 'Start live with Period 3' })
      );

      expect(launch).toHaveBeenCalledWith(['r1'], { live: true });
      expect(onOpen).toHaveBeenCalledWith('live-1');
    });

    it('asks which class, then starts live', async () => {
      launch.mockResolvedValueOnce({ sessionId: 'live-2' });
      const onOpen = vi.fn();
      showVa([roster('r1', 'Period 3'), roster('r2', 'Period 5')], { onOpen });

      await userEvent.click(screen.getByRole('button', { name: 'Start live' }));
      await userEvent.click(screen.getByRole('button', { name: 'Period 5' }));

      expect(launch).toHaveBeenCalledWith(['r2'], { live: true });
      expect(onOpen).toHaveBeenCalledWith('live-2');
    });

    it('opens nothing when the live start fails', async () => {
      launch.mockResolvedValueOnce(null);
      const onOpen = vi.fn();
      showVa([roster('r1', 'Period 3')], { onOpen });

      await userEvent.click(
        screen.getByRole('button', { name: 'Start live with Period 3' })
      );

      expect(onOpen).not.toHaveBeenCalled();
    });

    it('offers the player again and End once a live run started', async () => {
      state = {
        status: 'launched',
        result: { sessionId: 's1' } as { sessionId: string; code: string },
        live: true,
        error: null,
      };
      const onOpen = vi.fn();
      showVa([roster('r1', 'Period 3')], { onOpen });

      await userEvent.click(
        screen.getByRole('button', { name: 'Open live mode' })
      );
      expect(onOpen).toHaveBeenCalledWith('s1');
      expect(
        screen.getByRole('button', { name: 'End video activity' })
      ).toBeVisible();
    });

    it('offers an open live run the sub started before a reload', async () => {
      const onOpen = vi.fn();
      showVa([roster('r1', 'Period 3')], { openSessionId: 'earlier', onOpen });

      expect(
        screen.queryByRole('button', { name: /Start/ })
      ).not.toBeInTheDocument();
      await userEvent.click(
        screen.getByRole('button', { name: 'Open live mode' })
      );
      expect(onOpen).toHaveBeenCalledWith('earlier');
    });
  });
});

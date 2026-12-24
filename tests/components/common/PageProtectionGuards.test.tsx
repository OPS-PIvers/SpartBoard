import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PageProtectionGuards,
  ResultsPageGuards,
} from '@/components/common/PageProtectionGuards';
import { StudentPeriodPausedOverlay } from '@/components/student/StudentPeriodPausedOverlay';
import { RESULTS_PROTECTION_DEFAULTS } from '@/types';
import {
  getHandOffState,
  markHandedOff,
  resetHandOffForTests,
} from '@/utils/attemptHandOff';

const OFF = { blockClipboard: false, blockPrint: false, fullscreen: false };

const profile = vi.hoisted(() => ({
  check: vi.fn<() => Promise<'ok' | 'wrong-profile' | 'other-browser'>>(),
}));
vi.mock('@/utils/schoolProfile', async (original) => ({
  ...(await original<typeof import('@/utils/schoolProfile')>()),
  checkSchoolProfile: profile.check,
}));

let fullscreenElement: Element | null = null;
let requestFullscreen: ReturnType<typeof vi.fn<() => Promise<void>>>;
let exitFullscreen: ReturnType<typeof vi.fn<() => Promise<void>>>;

beforeEach(() => {
  fullscreenElement = null;
  Object.defineProperty(document, 'fullscreenEnabled', {
    configurable: true,
    get: () => true,
  });
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => fullscreenElement,
  });
  requestFullscreen = vi.fn<() => Promise<void>>(() => {
    fullscreenElement = document.documentElement;
    document.dispatchEvent(new Event('fullscreenchange'));
    return Promise.resolve();
  });
  exitFullscreen = vi.fn<() => Promise<void>>(() => {
    fullscreenElement = null;
    document.dispatchEvent(new Event('fullscreenchange'));
    return Promise.resolve();
  });
  document.documentElement.requestFullscreen = requestFullscreen;
  document.exitFullscreen = exitFullscreen;
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'maxTouchPoints');
  resetHandOffForTests();
  vi.restoreAllMocks();
  document
    .querySelectorAll('style[data-print-block]')
    .forEach((s) => s.remove());
});

const leaveFullscreen = () =>
  act(() => {
    fullscreenElement = null;
    document.dispatchEvent(new Event('fullscreenchange'));
  });

describe('PageProtectionGuards print block', () => {
  it('hides the page from print and swallows Ctrl+P only while on', () => {
    const { rerender } = render(
      <PageProtectionGuards protections={{ ...OFF, blockPrint: true }} />
    );
    expect(document.querySelector('style[data-print-block]')).not.toBeNull();
    const event = new KeyboardEvent('keydown', {
      key: 'p',
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);

    rerender(<PageProtectionGuards protections={OFF} />);
    expect(document.querySelector('style[data-print-block]')).toBeNull();
    const after = new KeyboardEvent('keydown', {
      key: 'p',
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});

describe('PageProtectionGuards clipboard block', () => {
  it('blocks paste on the whole page only with wholePage', () => {
    const { rerender } = render(
      <PageProtectionGuards protections={{ ...OFF, blockClipboard: true }} />
    );
    const first = new Event('paste', { cancelable: true, bubbles: true });
    document.body.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(false);

    rerender(
      <PageProtectionGuards
        protections={{ ...OFF, blockClipboard: true }}
        wholePage
      />
    );
    const second = new Event('paste', { cancelable: true, bubbles: true });
    document.body.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(true);
  });
});

describe('FullscreenCover', () => {
  it('covers the page until Start opens fullscreen, then asks to return', async () => {
    render(<PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />);
    expect(screen.getByText('This page requires fullscreen')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      await Promise.resolve();
    });
    expect(requestFullscreen).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();

    leaveFullscreen();
    expect(
      screen.getByRole('button', { name: 'Return to fullscreen' })
    ).toBeTruthy();
  });

  it('is skipped where the device has no fullscreen', () => {
    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => false,
    });
    render(<PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leaves the fullscreen it opened once no longer required', async () => {
    const { rerender } = render(
      <PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      await Promise.resolve();
    });
    await act(async () => {
      rerender(<PageProtectionGuards protections={OFF} />);
      await Promise.resolve();
    });
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('keeps fullscreen when published results take over from the quiz', async () => {
    const { rerender } = render(
      <PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      await Promise.resolve();
    });
    await act(async () => {
      rerender(
        <>
          <PageProtectionGuards protections={OFF} />
          <ResultsPageGuards
            protection={{
              ...RESULTS_PROTECTION_DEFAULTS,
              fullscreenRequired: true,
            }}
            schoolProfile={false}
          />
        </>
      );
      await Promise.resolve();
    });
    expect(exitFullscreen).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a retry line when the browser refuses', async () => {
    document.documentElement.requestFullscreen = vi.fn<() => Promise<void>>(
      () => Promise.reject(new Error('denied'))
    );
    render(<PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      await Promise.resolve();
    });
    expect(screen.getByText("Fullscreen didn't open. Try again.")).toBeTruthy();
  });

  it('sends a Schoology-framed page to the host pop out and goes inert while waiting', () => {
    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => false,
    });
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(
      'https://orono.schoology.com/'
    );
    const { rerender } = render(
      <PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />
    );
    expect(
      screen.getByText('Use the pop out button on your class page.')
    ).toBeTruthy();
    expect(getHandOffState()).toBe('pop-out-pending');
    rerender(<PageProtectionGuards protections={OFF} />);
    expect(getHandOffState()).toBe('active');
  });

  it('lets a page framed by another host work without fullscreen', () => {
    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => false,
    });
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(
      'https://classroom.google.com/'
    );
    const { container } = render(
      <PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />
    );
    expect(container.innerHTML).toBe('');
    expect(getHandOffState()).toBe('active');
  });

  it('covers the page once the attempt moved to another tab', () => {
    render(<PageProtectionGuards protections={OFF} />);
    act(() => {
      markHandedOff();
    });
    expect(
      screen.getByRole('dialog', {
        name: 'This activity is open in another tab',
      })
    ).toBeTruthy();
  });

  it('skips fullscreen on an iPad, which leaves it whenever an answer box takes focus', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
    );
    Object.defineProperty(navigator, 'maxTouchPoints', {
      configurable: true,
      get: () => 5,
    });
    const { container } = render(
      <PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />
    );
    expect(container.innerHTML).toBe('');
    expect(requestFullscreen).not.toHaveBeenCalled();
  });

  it('skips the pop out on an iPad in a Schoology frame', () => {
    Object.defineProperty(navigator, 'maxTouchPoints', {
      configurable: true,
      get: () => 5,
    });
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
    );
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(
      'https://orono.schoology.com/'
    );
    const { container } = render(
      <PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />
    );
    expect(container.innerHTML).toBe('');
    expect(getHandOffState()).toBe('active');
  });

  it('still asks for fullscreen on a desktop browser claiming to be an iPad', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15'
    );
    Object.defineProperty(navigator, 'maxTouchPoints', {
      configurable: true,
      get: () => 0,
    });
    render(<PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />);
    expect(
      screen.getByRole('dialog', { name: 'This page requires fullscreen' })
    ).toBeTruthy();
  });

  it('still asks for fullscreen on a Mac without a touchscreen', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
    );
    Object.defineProperty(navigator, 'maxTouchPoints', {
      configurable: true,
      get: () => 0,
    });
    render(<PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />);
    expect(
      screen.getByRole('dialog', { name: 'This page requires fullscreen' })
    ).toBeTruthy();
  });

  it('shows nothing on a top-level page that cannot go fullscreen', () => {
    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => false,
    });
    const { container } = render(
      <PageProtectionGuards protections={{ ...OFF, fullscreen: true }} />
    );
    expect(container.innerHTML).toBe('');
  });
});

describe('SchoolProfileCover', () => {
  const show = async () => {
    render(
      <PageProtectionGuards protections={{ ...OFF, schoolProfile: true }} />
    );
    await act(() => Promise.resolve());
  };

  it('stays off the page in a school profile', async () => {
    profile.check.mockResolvedValue('ok');
    await show();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the fullscreen cover away until the profile cover is gone', async () => {
    profile.check.mockResolvedValue('wrong-profile');
    render(
      <PageProtectionGuards
        protections={{ ...OFF, fullscreen: true, schoolProfile: true }}
      />
    );
    await act(() => Promise.resolve());
    const dialog = screen.getByRole('dialog', {
      name: 'Switch to your school Chrome profile',
    });
    expect(dialog).toHaveFocus();
    profile.check.mockResolvedValue('ok');
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await act(() => Promise.resolve());
    expect(
      screen.getByRole('dialog', { name: 'This page requires fullscreen' })
    ).toHaveFocus();
  });

  it('gives way to the open in another tab cover', async () => {
    profile.check.mockResolvedValue('wrong-profile');
    markHandedOff();
    const onBlocked = vi.fn();
    render(
      <PageProtectionGuards
        protections={{ ...OFF, fullscreen: true, schoolProfile: true }}
        onSchoolProfileBlocked={onBlocked}
      />
    );
    await act(() => Promise.resolve());
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(
      screen.getByRole('dialog', {
        name: 'This activity is open in another tab',
      })
    ).toHaveFocus();
    expect(onBlocked).toHaveBeenLastCalledWith(true);
  });

  it('stays inert in a Schoology frame while the profile cover is up', async () => {
    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => false,
    });
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(
      'https://orono.schoology.com/'
    );
    profile.check.mockResolvedValue('wrong-profile');
    const { unmount } = render(
      <PageProtectionGuards
        protections={{ ...OFF, fullscreen: true, schoolProfile: true }}
      />
    );
    expect(getHandOffState()).toBe('pop-out-pending');
    await act(() => Promise.resolve());
    expect(getHandOffState()).toBe('pop-out-pending');
    unmount();
    expect(getHandOffState()).toBe('active');
  });

  it('never checks when the assignment does not ask for it', async () => {
    profile.check.mockClear();
    render(<PageProtectionGuards protections={OFF} />);
    await act(() => Promise.resolve());
    expect(profile.check).not.toHaveBeenCalled();
  });

  it('sends another browser to Chrome with a download link', async () => {
    profile.check.mockResolvedValue('other-browser');
    await show();
    expect(
      screen.getByRole('heading', { name: 'Open this in Chrome' })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Get Chrome/ })).toHaveAttribute(
      'href',
      'https://www.google.com/chrome/'
    );
  });

  it('checks again from the button once the student switches profile', async () => {
    profile.check.mockResolvedValue('wrong-profile');
    await show();
    expect(
      screen.getByRole('heading', {
        name: 'Switch to your school Chrome profile',
      })
    ).toBeInTheDocument();
    profile.check.mockResolvedValue('ok');
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await act(() => Promise.resolve());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reports each result so the teacher can see who is covered', async () => {
    const onBlocked = vi.fn();
    profile.check.mockResolvedValue('wrong-profile');
    render(
      <PageProtectionGuards
        protections={{ ...OFF, schoolProfile: true }}
        onSchoolProfileBlocked={onBlocked}
      />
    );
    await act(() => Promise.resolve());
    expect(onBlocked).toHaveBeenLastCalledWith(true);
    profile.check.mockResolvedValue('ok');
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await act(() => Promise.resolve());
    expect(onBlocked).toHaveBeenLastCalledWith(false);
  });

  it('covers the page when the student comes back in the wrong profile', async () => {
    profile.check.mockResolvedValue('ok');
    await show();
    profile.check.mockResolvedValue('wrong-profile');
    window.dispatchEvent(new Event('focus'));
    await act(() => Promise.resolve());
    expect(
      screen.getByRole('heading', {
        name: 'Return to your school Chrome profile',
      })
    ).toBeInTheDocument();
  });
});

describe('ResultsPageGuards', () => {
  it('covers published results until fullscreen opens when the teacher requires it', async () => {
    render(
      <ResultsPageGuards
        protection={{
          ...RESULTS_PROTECTION_DEFAULTS,
          fullscreenRequired: true,
        }}
        schoolProfile={false}
      />
    );
    expect(
      screen.getByRole('heading', { name: 'This page requires fullscreen' })
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      await Promise.resolve();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows nothing for results published without fullscreen or a school profile', async () => {
    profile.check.mockClear();
    render(
      <ResultsPageGuards
        protection={RESULTS_PROTECTION_DEFAULTS}
        schoolProfile={false}
      />
    );
    await act(() => Promise.resolve());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(profile.check).not.toHaveBeenCalled();
  });

  it('covers published results outside a school Chrome profile', async () => {
    profile.check.mockResolvedValue('wrong-profile');
    render(<ResultsPageGuards protection={undefined} schoolProfile />);
    await act(() => Promise.resolve());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('a full cover shuts off the page behind it', () => {
  const Page = ({
    needsProfile,
    paused = false,
    late = false,
  }: {
    needsProfile: boolean;
    paused?: boolean;
    late?: boolean;
  }) => (
    <main>
      <div>
        <button>Answer A</button>
      </div>
      {late && <button>Next question</button>}
      {paused && <StudentPeriodPausedOverlay />}
      <PageProtectionGuards
        protections={{ ...OFF, schoolProfile: needsProfile }}
      />
    </main>
  );
  const shutOff = (name: string) =>
    screen.getByText(name).closest('[inert]') !== null;

  it('keeps answers out of reach under the school profile cover, then gives them back', async () => {
    profile.check.mockResolvedValue('wrong-profile');
    const { rerender } = render(<Page needsProfile />);
    const cover = await screen.findByRole('dialog', { name: /./ });
    expect(shutOff('Answer A')).toBe(true);
    expect(cover.closest('[inert]')).toBeNull();

    rerender(<Page needsProfile late />);
    await waitFor(() => expect(shutOff('Next question')).toBe(true));

    rerender(<Page needsProfile={false} late />);
    expect(shutOff('Answer A')).toBe(false);
    expect(shutOff('Next question')).toBe(false);
  });

  it('does the same under the pause cover', () => {
    const { rerender } = render(<Page needsProfile={false} paused />);
    expect(shutOff('Answer A')).toBe(true);
    rerender(<Page needsProfile={false} />);
    expect(shutOff('Answer A')).toBe(false);
  });

  it('keeps the school profile cover usable over a paused page', async () => {
    profile.check.mockResolvedValue('wrong-profile');
    const { rerender } = render(<Page needsProfile paused />);
    const cover = await screen.findByRole('dialog', { name: /./ });
    expect(cover.closest('[inert]')).toBeNull();
    rerender(<Page needsProfile />);
    expect(shutOff('Answer A')).toBe(true);
  });
});

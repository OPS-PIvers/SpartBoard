import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertOverlay } from '@/components/common/AlertOverlay';
import { Modal } from '@/components/common/Modal';
import { PageProtectionGuards } from '@/components/common/PageProtectionGuards';
import { TabWarningModal } from '@/components/common/TabWarningModal';
import { StudentPeriodPausedOverlay } from '@/components/student/StudentPeriodPausedOverlay';
import { StudentAbsentScreen } from '@/components/student/StudentPeriodScreens';
import { Z_INDEX } from '@/config/zIndex';
import { markHandedOff, resetHandOffForTests } from '@/utils/attemptHandOff';
import { isPageCovered } from '@/utils/pageCovers';

const profile = vi.hoisted(() => ({
  check: vi.fn<() => Promise<'ok' | 'wrong-profile' | 'other-browser'>>(),
}));
vi.mock('@/utils/schoolProfile', async (original) => ({
  ...(await original<typeof import('@/utils/schoolProfile')>()),
  checkSchoolProfile: profile.check,
}));

const sheet = document.createElement('style');
sheet.textContent = `
  .fixed { position: fixed } .absolute { position: absolute }
  .relative { position: relative } .sticky { position: sticky }
  .z-10 { z-index: 10 } .z-50 { z-index: 50 }
  .z-modal { z-index: ${Z_INDEX.modal} }
  .z-overlay { z-index: ${Z_INDEX.overlay} }
  .z-quiz-lock { z-index: ${Z_INDEX.quizLockOverlay} }
  .z-quiz-lock-top { z-index: ${Z_INDEX.quizLockTop} }`;
beforeAll(() => document.head.append(sheet));
afterAll(() => sheet.remove());

let canGoFullscreen = true;
beforeEach(() => {
  canGoFullscreen = true;
  profile.check.mockResolvedValue('wrong-profile');
  Object.defineProperty(document, 'fullscreenEnabled', {
    configurable: true,
    get: () => canGoFullscreen,
  });
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => null,
  });
  document.documentElement.requestFullscreen = () => Promise.resolve();
});
afterEach(() => {
  resetHandOffForTests();
  vi.restoreAllMocks();
});

const COVER_TEXT = {
  otherTab: 'This activity is open in another tab',
  profile: 'Switch to your school Chrome profile',
  tabWarning: 'Back to my assignment',
  unlock: 'Resume',
  popOut: 'Open this activity in a new tab',
  fullscreen: 'This page requires fullscreen',
  pause: 'Paused for your class',
} as const;
type Cover = keyof typeof COVER_TEXT;
const TOP_FIRST = Object.keys(COVER_TEXT) as Cover[];

const Page: React.FC<{ up: readonly Cover[]; absent?: boolean }> = ({
  up,
  absent = false,
}) => {
  const on = (cover: Cover) => up.includes(cover);
  if (absent) return <StudentAbsentScreen title="Cells quiz" />;
  return (
    <>
      <PageProtectionGuards
        protections={{
          blockClipboard: false,
          blockPrint: false,
          fullscreen: on('fullscreen') || on('popOut'),
          schoolProfile: on('profile'),
        }}
      />
      <div className="relative">
        {on('unlock') && (
          <AlertOverlay
            layer="page"
            className=""
            icon={null}
            title="Attempt unlocked"
            body={null}
          >
            <button>Resume</button>
          </AlertOverlay>
        )}
        <header className="sticky z-10">
          <button>Raise hand</button>
        </header>
        {on('tabWarning') && (
          <TabWarningModal
            count={1}
            threshold={3}
            rule={null}
            away={null}
            onDismiss={() => undefined}
          />
        )}
        <textarea aria-label="Answer" defaultValue="Answer" />
      </div>
      {on('pause') && <StudentPeriodPausedOverlay wholePage />}
    </>
  );
};

const settle = () => act(() => new Promise<void>((done) => setTimeout(done)));

const setUp = (cover: Cover) => {
  if (cover === 'otherTab') act(() => markHandedOff());
  if (cover === 'popOut') {
    canGoFullscreen = false;
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(
      'https://orono.schoology.com/'
    );
  }
};

const usable = (text: string) =>
  screen.getByText(text).closest('[inert]') === null;
const REPLACES: Partial<Record<Cover, readonly Cover[]>> = {
  otherTab: ['profile', 'fullscreen', 'popOut'],
  profile: ['fullscreen', 'popOut'],
  popOut: ['fullscreen'],
};

const expectOnlyTopUsable = (up: readonly Cover[]) => {
  const top = TOP_FIRST.find((cover) => up.includes(cover));
  if (!top) {
    expect(document.querySelector('[inert]')).toBeNull();
    expect(isPageCovered()).toBe(false);
    return;
  }
  expect(usable(COVER_TEXT[top])).toBe(true);
  for (const cover of up)
    if (cover !== top && !REPLACES[top]?.includes(cover))
      expect(usable(COVER_TEXT[cover])).toBe(false);
  expect(usable('Raise hand')).toBe(false);
  expect(screen.getByLabelText('Answer').closest('[inert]')).not.toBeNull();
};

const PAIRS = TOP_FIRST.flatMap((first) =>
  TOP_FIRST.filter(
    (second) =>
      second !== first && !(first === 'popOut' && second === 'fullscreen')
  )
    .filter((second) => !(first === 'fullscreen' && second === 'popOut'))
    .map((second) => [first, second] as const)
);

describe('two student covers at once', () => {
  it.each(PAIRS)('%s then %s', async (first, second) => {
    if (first === 'popOut' || second === 'popOut') setUp('popOut');
    const { rerender } = render(<Page up={[]} />);
    const show = async (up: Cover[]) => {
      if (up.includes('otherTab')) setUp('otherTab');
      else act(() => resetHandOffForTests());
      rerender(<Page up={up} />);
      await settle();
      expectOnlyTopUsable(up);
    };
    await show([first]);
    await show([first, second]);
    await show([second]);
    await show([first, second]);
    await show([first]);
    await show([]);
  });

  it.each(TOP_FIRST)('%s then marked absent', async (cover) => {
    setUp(cover);
    const { rerender } = render(<Page up={[cover]} />);
    await settle();
    rerender(<Page up={[cover]} absent />);
    await settle();
    expect(document.querySelector('[inert]')).toBeNull();
  });
});

describe('leaving fullscreen with a tab warning up', () => {
  const Quiz = () => {
    const [warned, setWarned] = useState(true);
    return (
      <>
        <PageProtectionGuards
          protections={{
            blockClipboard: false,
            blockPrint: false,
            fullscreen: true,
          }}
        />
        <textarea aria-label="Answer" />
        {warned && (
          <TabWarningModal
            count={1}
            threshold={3}
            rule={null}
            away={null}
            onDismiss={() => setWarned(false)}
          />
        )}
      </>
    );
  };

  it('lets the keyboard close the warning, then reach the fullscreen button', async () => {
    const user = userEvent.setup();
    render(<Quiz />);
    expect(screen.getByRole('alertdialog')).toHaveFocus();
    await user.tab();
    expect(screen.getByText('Back to my assignment')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
  });
});

describe('what stays on over a cover', () => {
  it('keeps a dialog that opens over the pause cover usable and focused', () => {
    const Paused = ({ asking }: { asking: boolean }) => (
      <>
        <button>Answer</button>
        <StudentPeriodPausedOverlay wholePage />
        <Modal isOpen={asking} onClose={() => undefined} title="Sign out?">
          <button>Sign out</button>
        </Modal>
      </>
    );
    const { rerender } = render(<Paused asking={false} />);
    rerender(<Paused asking />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.closest('[inert]')).toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(usable('Answer')).toBe(false);
  });

  it('shuts off a dialog that a higher cover hides, then gives it back', async () => {
    const Results = ({ covered }: { covered: boolean }) => (
      <>
        <PageProtectionGuards
          protections={{
            blockClipboard: false,
            blockPrint: false,
            fullscreen: covered,
          }}
        />
        <Modal isOpen onClose={() => undefined} title="Stay on this tab">
          <button>I understand</button>
        </Modal>
      </>
    );
    const { rerender } = render(<Results covered={false} />);
    rerender(<Results covered />);
    await settle();
    expect(usable('I understand')).toBe(false);
    rerender(<Results covered={false} />);
    await settle();
    expect(usable('I understand')).toBe(true);
  });

  it('keeps the View as banner usable', () => {
    render(
      <>
        {createPortal(
          <div className="fixed" style={{ zIndex: Z_INDEX.viewAsBanner }}>
            <button>Exit</button>
          </div>,
          document.body
        )}
        <Page up={['fullscreen']} />
      </>
    );
    expect(usable('Exit')).toBe(true);
  });

  it('covers only the frame of a teacher preview, not its toolbar', () => {
    render(
      <div>
        <button>Exit student view</button>
        <div style={{ transform: 'translateZ(0)' }}>
          <Page up={['tabWarning']} />
        </div>
      </div>
    );
    expect(usable('Exit student view')).toBe(true);
    expect(usable('Raise hand')).toBe(false);
  });

  it('leaves alone what the page itself turned off or on under a cover', async () => {
    const Drawing = ({
      gated,
      paused,
    }: {
      gated: boolean;
      paused: boolean;
    }) => (
      <>
        <div inert={gated}>Canvas</div>
        {paused && <StudentPeriodPausedOverlay />}
      </>
    );
    const { rerender } = render(<Drawing gated paused={false} />);
    rerender(<Drawing gated paused />);
    rerender(<Drawing gated={false} paused />);
    await settle();
    expect(usable('Canvas')).toBe(false);
    rerender(<Drawing gated={false} paused={false} />);
    expect(usable('Canvas')).toBe(true);
    rerender(<Drawing gated={false} paused />);
    rerender(<Drawing gated paused />);
    await settle();
    rerender(<Drawing gated paused={false} />);
    expect(usable('Canvas')).toBe(false);
  });
});

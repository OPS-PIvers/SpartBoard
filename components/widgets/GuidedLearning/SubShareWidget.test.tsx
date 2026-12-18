import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import React from 'react';
import { SubShareGuidedLearningWidget } from './SubShareWidget';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import type { WidgetData } from '@/types';
import { subShareContextValue } from '@/tests/helpers/subShareContext';

const getDoc = vi.fn<(ref: { __path: string }) => Promise<unknown>>();
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, ...path: string[]) => ({
    __path: path.join('/'),
  })),
  getDoc: (ref: { __path: string }): Promise<unknown> => getDoc(ref),
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

vi.mock('./components/GuidedLearningPlayer', () => ({
  GuidedLearningPlayer: ({
    set,
    teacherMode,
    revealAnswers,
    onAnswer,
    onStepEvent,
  }: {
    set: { title: string };
    teacherMode?: boolean;
    revealAnswers?: boolean;
    onAnswer?: unknown;
    onStepEvent?: unknown;
  }) => (
    <div
      data-testid="gl-player"
      data-teacher={teacherMode ? 'yes' : 'no'}
      data-reveal={revealAnswers ? 'yes' : 'no'}
      data-records={onAnswer || onStepEvent ? 'yes' : 'no'}
    >
      {set.title}
    </div>
  ),
}));

vi.mock('@/components/subs/SubLaunchPanel', () => ({
  SubLaunchPanel: ({ kind, widgetId }: { kind: string; widgetId: string }) => (
    <div data-testid="sub-launch" data-kind={kind} data-widget={widgetId} />
  ),
}));

const widget = (config: Record<string, unknown>) =>
  ({
    id: 'w1',
    type: 'guided-learning',
    config: { view: 'player', ...config },
  }) as unknown as WidgetData;

const inShare = (
  loadKey: () => Promise<{ payload: unknown; denied: boolean }>
) =>
  function InShare({ children }: { children: React.ReactNode }) {
    return (
      <SubShareContentContext.Provider
        value={subShareContextValue({
          shareId: 'share-1',
          version: 0,
          load: () => Promise.resolve(null),
          loadKey,
        })}
      >
        {children}
      </SubShareContentContext.Provider>
    );
  };

const bundled = (title: string) => () =>
  Promise.resolve({
    payload: { set: { id: 'set-1', title, steps: [] } },
    denied: false,
  });
const nothingBundled = () => Promise.resolve({ payload: null, denied: false });

beforeEach(() => {
  getDoc.mockReset();
  getDoc.mockResolvedValue({ exists: () => false });
});

describe('SubShareGuidedLearningWidget', () => {
  it('plays the set the share carried, not a library', async () => {
    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      { wrapper: inShare(bundled('Plant cell')) }
    );

    const player = await screen.findByTestId('gl-player');
    expect(player).toHaveTextContent('Plant cell');
  });

  it('plays without teacher mode, with Reveal answer, and records nothing', async () => {
    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      { wrapper: inShare(bundled('Plant cell')) }
    );

    const player = await screen.findByTestId('gl-player');
    expect(player).toHaveAttribute('data-teacher', 'no');
    expect(player).toHaveAttribute('data-reveal', 'yes');
    expect(player).toHaveAttribute('data-records', 'no');
  });

  it('never reads the building collection when the share carried the set', async () => {
    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      { wrapper: inShare(bundled('Plant cell')) }
    );

    await screen.findByTestId('gl-player');
    expect(getDoc).not.toHaveBeenCalled();
  });

  it('falls back to a building set the share did not bundle', async () => {
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ id: 'set-1', title: 'Fire drill', steps: [] }),
    });

    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      { wrapper: inShare(nothingBundled) }
    );

    expect(await screen.findByTestId('gl-player')).toHaveTextContent(
      'Fire drill'
    );
    expect(getDoc.mock.calls[0][0].__path).toBe(
      'building_guided_learning/set-1'
    );
  });

  const denied = () => Promise.resolve({ payload: null, denied: true });

  it('says so when the share does not name this reader', async () => {
    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      { wrapper: inShare(denied) }
    );

    expect(await screen.findByText('Not shared with you')).toBeInTheDocument();
  });

  it('falls back to a building set even when the key read was refused', async () => {
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ id: 'set-1', title: 'Fire drill', steps: [] }),
    });

    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      { wrapper: inShare(denied) }
    );

    expect(await screen.findByTestId('gl-player')).toHaveTextContent(
      'Fire drill'
    );
    expect(screen.queryByText('Not shared with you')).not.toBeInTheDocument();
  });

  it('says so when neither the share nor the building collection has it', async () => {
    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      { wrapper: inShare(nothingBundled) }
    );

    expect(await screen.findByText('No guided activity')).toBeInTheDocument();
  });

  it('reads nothing when the widget had no set open', () => {
    const loadKey = vi.fn();
    render(
      <SubShareGuidedLearningWidget widget={widget({ playerSetId: null })} />,
      { wrapper: inShare(loadKey as never) }
    );

    expect(loadKey).not.toHaveBeenCalled();
    expect(getDoc).not.toHaveBeenCalled();
    expect(screen.getByText('No guided activity')).toBeInTheDocument();
  });
});

describe('SubShareGuidedLearningWidget launching', () => {
  it('offers to start the set the share bundled', async () => {
    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      { wrapper: inShare(bundled('Plant cell')) }
    );

    const panel = await screen.findByTestId('sub-launch');
    expect(panel).toHaveAttribute('data-kind', 'guidedLearning');
    expect(panel).toHaveAttribute('data-widget', 'w1');
  });

  it('offers nothing for a building set', async () => {
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ id: 'set-1', title: 'Fire drill', steps: [] }),
    });

    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      { wrapper: inShare(nothingBundled) }
    );

    await screen.findByTestId('gl-player');
    expect(screen.queryByTestId('sub-launch')).not.toBeInTheDocument();
  });

  it('plays a bundled building set without reading the collection or offering Launch', async () => {
    render(
      <SubShareGuidedLearningWidget
        widget={widget({ playerSetId: 'set-1' })}
      />,
      {
        wrapper: inShare(() =>
          Promise.resolve({
            payload: {
              set: { id: 'set-1', title: 'Fire drill', steps: [] },
              building: true,
            },
            denied: false,
          })
        ),
      }
    );

    expect(await screen.findByTestId('gl-player')).toHaveTextContent(
      'Fire drill'
    );
    expect(getDoc).not.toHaveBeenCalled();
    expect(screen.queryByTestId('sub-launch')).not.toBeInTheDocument();
  });
});

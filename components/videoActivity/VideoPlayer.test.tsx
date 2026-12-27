import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { YTPlayer } from '@/utils/youtube';
import { VideoPlayer } from './VideoPlayer';

const mockLoadYouTubeApi =
  vi.fn<(callback: () => void, onError?: () => void) => void>();
const mockExtractYouTubeId = vi.fn<(url: string) => string | null>();

vi.mock('@/utils/youtube', () => ({
  loadYouTubeApi: (callback: () => void, onError?: () => void) =>
    mockLoadYouTubeApi(callback, onError),
  loadYouTubeApiIn: (_win: Window, callback: () => void) =>
    mockLoadYouTubeApi(callback),
  extractYouTubeId: (url: string) => mockExtractYouTubeId(url),
  YT_PLAYER_STATE: {
    UNSTARTED: -1,
    ENDED: 0,
    PLAYING: 1,
    PAUSED: 2,
    BUFFERING: 3,
    CUED: 5,
  },
}));

interface MockPlayerOptions {
  events?: {
    onReady?: () => void;
    onError?: (event: { data: number }) => void;
    onApiChange?: () => void;
    onStateChange?: (event: { data: number }) => void;
  };
}

let autoReady = true;
let lastOptions: MockPlayerOptions | undefined;

const createMockPlayer = (): YTPlayer => ({
  playVideo: vi.fn(),
  pauseVideo: vi.fn(),
  stopVideo: vi.fn(),
  seekTo: vi.fn(),
  getCurrentTime: vi.fn(() => 0),
  getDuration: vi.fn(() => 120),
  getPlayerState: vi.fn(() => -1),
  destroy: vi.fn(),
});

class MockYTPlayer {
  constructor(_elementId: string, options: MockPlayerOptions) {
    lastOptions = options;
    if (autoReady) options.events?.onReady?.();
    return mockPlayerInstance;
  }
}

let mockPlayerInstance: YTPlayer;

describe('VideoPlayer', () => {
  const youtubeUrl = 'https://www.youtube.com/watch?v=abc123def45';
  const defaultProps = {
    youtubeUrl,
    questions: [],
    answeredQuestionIds: new Set<string>(),
    onQuestionTrigger: vi.fn(),
    onVideoEnd: vi.fn(),
    questionVisible: false,
    allowSkipping: false,
    autoPlay: false,
    seekRequest: null,
  };

  let player: YTPlayer;

  beforeEach(() => {
    vi.clearAllMocks();
    autoReady = true;
    lastOptions = undefined;

    player = createMockPlayer();
    mockPlayerInstance = player;
    mockLoadYouTubeApi.mockImplementation((callback) => callback());
    mockExtractYouTubeId.mockReturnValue('abc123def45');

    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 1)
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    window.YT = {
      Player: MockYTPlayer as unknown as NonNullable<Window['YT']>['Player'],
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.YT;
  });

  it('does not replay the same seek request when question visibility changes', () => {
    const seekRequest = { time: 12, nonce: 101 };
    const { rerender } = render(
      <VideoPlayer {...defaultProps} questionVisible={true} />
    );
    rerender(
      <VideoPlayer
        {...defaultProps}
        questionVisible={true}
        seekRequest={seekRequest}
      />
    );

    expect(player.seekTo).toHaveBeenCalledTimes(1);
    expect(player.seekTo).toHaveBeenCalledWith(12, true);
    expect(player.playVideo).not.toHaveBeenCalled();

    rerender(
      <VideoPlayer
        {...defaultProps}
        questionVisible={false}
        seekRequest={seekRequest}
      />
    );

    expect(player.seekTo).toHaveBeenCalledTimes(1);
  });

  it('handles a fresh seek nonce as a new rewind request', () => {
    const { rerender } = render(<VideoPlayer {...defaultProps} />);
    rerender(
      <VideoPlayer {...defaultProps} seekRequest={{ time: 8, nonce: 201 }} />
    );
    rerender(
      <VideoPlayer {...defaultProps} seekRequest={{ time: 3, nonce: 202 }} />
    );

    expect(player.seekTo).toHaveBeenCalledTimes(2);
    expect(player.seekTo).toHaveBeenNthCalledWith(1, 8, true);
    expect(player.seekTo).toHaveBeenNthCalledWith(2, 3, true);
  });

  it('ignores a seek request already present at mount', () => {
    autoReady = false;
    render(
      <VideoPlayer {...defaultProps} seekRequest={{ time: 90, nonce: 401 }} />
    );
    act(() => lastOptions?.events?.onReady?.());
    expect(player.seekTo).not.toHaveBeenCalled();
  });

  it('applies a seek request that arrived before the player was ready, once', () => {
    autoReady = false;
    let finishLoad: () => void = vi.fn();
    mockLoadYouTubeApi.mockImplementation((callback) => {
      finishLoad = callback;
    });
    const { rerender } = render(<VideoPlayer {...defaultProps} />);
    rerender(
      <VideoPlayer {...defaultProps} seekRequest={{ time: 120, nonce: 301 }} />
    );
    act(() => finishLoad());
    expect(player.seekTo).not.toHaveBeenCalled();

    act(() => lastOptions?.events?.onReady?.());
    expect(player.seekTo).toHaveBeenCalledTimes(1);
    expect(player.seekTo).toHaveBeenCalledWith(120, true);
    expect(player.playVideo).not.toHaveBeenCalled();

    rerender(
      <VideoPlayer
        {...defaultProps}
        questionVisible={true}
        seekRequest={{ time: 120, nonce: 301 }}
      />
    );
    expect(player.seekTo).toHaveBeenCalledTimes(1);
  });

  it('leaves an unready player alone when pause or question state changes', () => {
    autoReady = false;
    const unready = { destroy: vi.fn() } as unknown as YTPlayer;
    mockPlayerInstance = unready;
    const { rerender } = render(
      <VideoPlayer {...defaultProps} autoPlay teacherMode paused />
    );
    expect(() => {
      rerender(<VideoPlayer {...defaultProps} autoPlay teacherMode />);
      rerender(
        <VideoPlayer
          {...defaultProps}
          autoPlay
          teacherMode
          paused
          questionVisible
        />
      );
    }).not.toThrow();

    Object.assign(unready, createMockPlayer(), { destroy: unready.destroy });
    rerender(<VideoPlayer {...defaultProps} autoPlay teacherMode />);
    act(() => lastOptions?.events?.onReady?.());
    expect(unready.playVideo).toHaveBeenCalledTimes(1);
  });

  it('destroys a player that never became ready on unmount', () => {
    autoReady = false;
    const { unmount } = render(<VideoPlayer {...defaultProps} />);
    unmount();
    expect(player.destroy).toHaveBeenCalledTimes(1);
  });

  describe('RAF generation guard', () => {
    let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
    let nextRafId: number;

    beforeEach(() => {
      rafQueue = [];
      nextRafId = 1;
      vi.stubGlobal(
        'requestAnimationFrame',
        vi.fn((cb: FrameRequestCallback) => {
          const id = nextRafId++;
          rafQueue.push({ id, cb });
          return id;
        })
      );
      vi.stubGlobal(
        'cancelAnimationFrame',
        vi.fn((id: number) => {
          rafQueue = rafQueue.filter((entry) => entry.id !== id);
        })
      );
    });

    const flushFrame = (timestamp: number) => {
      const pending = rafQueue;
      rafQueue = [];
      for (const { cb } of pending) cb(timestamp);
    };

    it('stops rescheduling once polling is stopped, even for a frame that fires after cancellation', () => {
      player.getPlayerState = vi.fn(() => 1);

      const { unmount } = render(<VideoPlayer {...defaultProps} />);

      expect(rafQueue).toHaveLength(1);

      const orphaned = rafQueue[0].cb;
      unmount();
      expect(rafQueue).toHaveLength(0);

      orphaned(1000);
      expect(rafQueue).toHaveLength(0);
    });

    it('keeps a remounted player running while the previous loop stays dormant', () => {
      player.getPlayerState = vi.fn(() => 1);

      const { unmount } = render(<VideoPlayer {...defaultProps} />);
      const staleTick = rafQueue[0].cb;
      unmount();

      const secondPlayer = createMockPlayer();
      secondPlayer.getPlayerState = vi.fn(() => 1);
      mockPlayerInstance = secondPlayer;
      render(<VideoPlayer {...defaultProps} />);
      expect(rafQueue).toHaveLength(1);

      staleTick(1000);
      expect(rafQueue).toHaveLength(1);

      flushFrame(1000);
      expect(rafQueue).toHaveLength(1);
      expect(secondPlayer.getPlayerState).toHaveBeenCalled();
    });

    const Q1 = {
      id: 'q1',
      timestamp: 10,
      text: 'Q',
      type: 'MC',
    } as const;

    it('lets the video play on to its end once every question is answered', () => {
      player.getPlayerState = vi.fn(() => 1);
      player.getCurrentTime = vi.fn(() => 50);
      const onVideoEnd = vi.fn();
      render(
        <VideoPlayer
          {...defaultProps}
          questions={[Q1]}
          answeredQuestionIds={new Set(['q1'])}
          onVideoEnd={onVideoEnd}
        />
      );
      flushFrame(1000);
      expect(player.seekTo).not.toHaveBeenCalled();
      act(() => lastOptions?.events?.onStateChange?.({ data: 0 }));
      expect(onVideoEnd).toHaveBeenCalledTimes(1);
    });

    it('sends a playhead past an unanswered question back to it', () => {
      player.getPlayerState = vi.fn(() => 1);
      player.getCurrentTime = vi.fn(() => 50);
      render(
        <VideoPlayer
          {...defaultProps}
          questions={[Q1, { ...Q1, id: 'q2', timestamp: 30 }]}
          answeredQuestionIds={new Set(['q1'])}
        />
      );
      flushFrame(1000);
      expect(player.seekTo).toHaveBeenCalledWith(30.75, true);
    });

    it('teacher mode reports ticks and never seeks back or triggers questions', () => {
      player.getPlayerState = vi.fn(() => 1);
      player.getCurrentTime = vi.fn(() => 50);
      const onTick = vi.fn();
      const onQuestionTrigger = vi.fn();
      render(
        <VideoPlayer
          {...defaultProps}
          questions={[{ id: 'q1', timestamp: 10, text: 'Q', type: 'MC' }]}
          onQuestionTrigger={onQuestionTrigger}
          teacherMode
          onTick={onTick}
        />
      );
      flushFrame(1000);
      expect(onTick).toHaveBeenCalledWith(50, 120, true);
      expect(player.seekTo).not.toHaveBeenCalled();
      expect(onQuestionTrigger).not.toHaveBeenCalled();
    });

    it('still sends a student back who skipped ahead, after pausing and playing with the buttons', () => {
      let state = 1;
      player.getPlayerState = vi.fn(() => state);
      player.getCurrentTime = vi.fn(() => 90);
      const onQuestionTrigger = vi.fn();
      render(
        <VideoPlayer
          {...defaultProps}
          questions={[{ id: 'q1', timestamp: 30, text: 'Q', type: 'MC' }]}
          onQuestionTrigger={onQuestionTrigger}
        />
      );
      act(() => lastOptions?.events?.onStateChange?.({ data: 1 }));
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      expect(player.pauseVideo).toHaveBeenCalledTimes(1);
      state = 2;
      act(() => lastOptions?.events?.onStateChange?.({ data: 2 }));
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      expect(player.playVideo).toHaveBeenCalledTimes(1);
      state = 1;
      act(() => flushFrame(1000));
      expect(player.seekTo).toHaveBeenCalledWith(30.75, true);
      expect(onQuestionTrigger).not.toHaveBeenCalled();
    });

    it('ends the video once at the clip end and stops polling', () => {
      player.getPlayerState = vi.fn(() => 1);
      player.getCurrentTime = vi.fn(() => 60);
      const onVideoEnd = vi.fn();
      render(
        <VideoPlayer
          {...defaultProps}
          onVideoEnd={onVideoEnd}
          clip={{ start: 10, end: 60 }}
        />
      );
      flushFrame(1000);
      expect(player.pauseVideo).toHaveBeenCalled();
      expect(onVideoEnd).toHaveBeenCalledTimes(1);
      expect(rafQueue).toHaveLength(0);
    });

    it('does not end at the clip end while a question is still unanswered', () => {
      player.getPlayerState = vi.fn(() => 1);
      player.getCurrentTime = vi.fn(() => 61);
      const onVideoEnd = vi.fn();
      render(
        <VideoPlayer
          {...defaultProps}
          allowSkipping
          questions={[{ id: 'q1', timestamp: 61, text: 'Q', type: 'MC' }]}
          onVideoEnd={onVideoEnd}
          clip={{ end: 60 }}
        />
      );
      flushFrame(1000);
      expect(onVideoEnd).not.toHaveBeenCalled();
    });

    it('pauses on a note it has just reached and shows it once', () => {
      player.getPlayerState = vi.fn(() => 1);
      player.getCurrentTime = vi.fn(() => 20.2);
      const onNoteTrigger = vi.fn();
      const note = { id: 'n1', timestamp: 20, text: 'Look here' };
      render(
        <VideoPlayer
          {...defaultProps}
          notes={[note]}
          onNoteTrigger={onNoteTrigger}
        />
      );
      flushFrame(1000);
      flushFrame(2000);
      expect(player.pauseVideo).toHaveBeenCalledTimes(1);
      expect(onNoteTrigger).toHaveBeenCalledTimes(1);
      expect(onNoteTrigger).toHaveBeenCalledWith(note);
    });

    it('skips a note well behind a resumed playhead', () => {
      player.getPlayerState = vi.fn(() => 1);
      player.getCurrentTime = vi.fn(() => 90);
      const onNoteTrigger = vi.fn();
      render(
        <VideoPlayer
          {...defaultProps}
          allowSkipping
          notes={[{ id: 'n1', timestamp: 20, text: 'Look here' }]}
          onNoteTrigger={onNoteTrigger}
        />
      );
      flushFrame(1000);
      expect(onNoteTrigger).not.toHaveBeenCalled();
    });

    it('moves a playhead before the clip start up to the start', () => {
      player.getPlayerState = vi.fn(() => 1);
      player.getCurrentTime = vi.fn(() => 2);
      render(<VideoPlayer {...defaultProps} clip={{ start: 30 }} />);
      flushFrame(1000);
      expect(player.seekTo).toHaveBeenCalledWith(30, true);
    });
  });

  describe('load failure card', () => {
    const FAIL = /won.t play here/;

    it('shows the card for a link with no video id', () => {
      mockExtractYouTubeId.mockReturnValue(null);
      render(
        <VideoPlayer {...defaultProps} youtubeUrl="https://example.com" />
      );
      expect(screen.getByText(FAIL)).toBeTruthy();
    });

    it('hides the student actions in teacher mode', () => {
      mockExtractYouTubeId.mockReturnValue(null);
      render(
        <VideoPlayer
          {...defaultProps}
          youtubeUrl="https://example.com"
          teacherMode
        />
      );
      expect(screen.getByText(FAIL)).toBeTruthy();
      expect(screen.queryByText('Tell your teacher.')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });

    it('shows the student actions outside teacher mode', () => {
      mockExtractYouTubeId.mockReturnValue(null);
      render(
        <VideoPlayer {...defaultProps} youtubeUrl="https://example.com" />
      );
      expect(screen.getByText('Tell your teacher.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });

    it('shows no card for an empty link', () => {
      mockExtractYouTubeId.mockReturnValue(null);
      render(<VideoPlayer {...defaultProps} youtubeUrl="" />);
      expect(screen.queryByText(FAIL)).toBeNull();
    });

    it('shows the card when the player reports an error', () => {
      render(<VideoPlayer {...defaultProps} />);
      expect(screen.queryByText(FAIL)).toBeNull();
      act(() => lastOptions?.events?.onError?.({ data: 150 }));
      expect(screen.getByText(FAIL)).toBeTruthy();
    });

    it('shows the card when the player is never ready, but not when it is', () => {
      vi.useFakeTimers();
      try {
        autoReady = false;
        render(<VideoPlayer {...defaultProps} />);
        act(() => {
          vi.advanceTimersByTime(15000);
        });
        expect(screen.getByText(FAIL)).toBeTruthy();
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not show the card when ready arrives before the timeout', () => {
      vi.useFakeTimers();
      try {
        render(<VideoPlayer {...defaultProps} />);
        act(() => {
          vi.advanceTimersByTime(15000);
        });
        expect(screen.queryByText(FAIL)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('shows the card when the script fails to load', () => {
      mockLoadYouTubeApi.mockImplementation((_cb, onError) => onError?.());
      render(<VideoPlayer {...defaultProps} />);
      expect(screen.getByText(FAIL)).toBeTruthy();
    });
  });

  describe('student controls', () => {
    const track = { languageCode: 'en' };
    const withCaptions = (current: unknown, list: unknown[] = []) => {
      player.getOption = vi.fn((_module: string, option: string) =>
        option === 'track' ? current : list
      );
      player.setOption = vi.fn();
    };
    const apiChange = () => act(() => lastOptions?.events?.onApiChange?.());

    afterEach(() => {
      const on = screen.queryByRole('button', {
        name: 'Captions',
        pressed: true,
      });
      if (on) fireEvent.click(on);
      window.localStorage.clear();
    });

    it('starts pressed when YouTube already shows captions, and turns them off', () => {
      withCaptions(track, [track]);
      render(<VideoPlayer {...defaultProps} />);
      apiChange();
      const button = screen.getByRole('button', { name: 'Captions' });
      expect(button).toHaveAttribute('aria-pressed', 'true');
      expect(player.setOption).not.toHaveBeenCalled();
      fireEvent.click(button);
      expect(button).toHaveAttribute('aria-pressed', 'false');
      expect(player.setOption).toHaveBeenLastCalledWith(
        'captions',
        'track',
        {}
      );
    });

    it('turns captions on and off and tells YouTube each time', () => {
      withCaptions({}, [track]);
      render(<VideoPlayer {...defaultProps} />);
      apiChange();
      const button = screen.getByRole('button', { name: 'Captions' });
      expect(button).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(button);
      expect(button).toHaveAttribute('aria-pressed', 'true');
      expect(player.setOption).toHaveBeenLastCalledWith(
        'captions',
        'track',
        track
      );
      fireEvent.click(button);
      expect(player.setOption).toHaveBeenLastCalledWith(
        'captions',
        'track',
        {}
      );
    });

    it('tells YouTube once when it repeats the same captions', () => {
      withCaptions({}, [{ languageCode: 'ar' }, track]);
      render(<VideoPlayer {...defaultProps} />);
      apiChange();
      vi.mocked(player.setOption)?.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'Captions' }));
      expect(player.setOption).toHaveBeenCalledTimes(1);
      expect(player.setOption).toHaveBeenLastCalledWith(
        'captions',
        'track',
        track
      );
      apiChange();
      expect(player.setOption).toHaveBeenCalledTimes(1);
    });

    it('keeps captions off for the next video once turned off', () => {
      withCaptions(track);
      const { unmount } = render(<VideoPlayer {...defaultProps} />);
      apiChange();
      const button = screen.getByRole('button', { name: 'Captions' });
      fireEvent.click(button);
      fireEvent.click(button);
      unmount();
      withCaptions(track);
      render(<VideoPlayer {...defaultProps} />);
      apiChange();
      expect(player.setOption).toHaveBeenCalledExactlyOnceWith(
        'captions',
        'track',
        {}
      );
    });

    it('keeps captions on for the next video', () => {
      withCaptions(track);
      const first = render(<VideoPlayer {...defaultProps} />);
      apiChange();
      fireEvent.click(screen.getByRole('button', { name: 'Captions' }));
      first.unmount();
      render(<VideoPlayer {...defaultProps} />);
      apiChange();
      expect(
        screen.getByRole('button', { name: 'Captions', pressed: true })
      ).toBeTruthy();
    });

    it('shows no captions button when the video has none', () => {
      withCaptions({}, []);
      const onCaptionsAvailable = vi.fn();
      render(
        <VideoPlayer
          {...defaultProps}
          onCaptionsAvailable={onCaptionsAvailable}
        />
      );
      apiChange();
      expect(screen.queryByRole('button', { name: 'Captions' })).toBeNull();
      expect(onCaptionsAvailable).not.toHaveBeenCalledWith(true);
    });

    it('turns the play button off while a question is open and after the video ends', () => {
      const { rerender } = render(
        <VideoPlayer {...defaultProps} questionVisible />
      );
      expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
      rerender(<VideoPlayer {...defaultProps} />);
      expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled();
      act(() => lastOptions?.events?.onStateChange?.({ data: 0 }));
      expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
    });

    it('leaves the buttons to the teacher bar in teacher mode', () => {
      withCaptions(track);
      const onCaptionsAvailable = vi.fn();
      render(
        <VideoPlayer
          {...defaultProps}
          teacherMode
          onCaptionsAvailable={onCaptionsAvailable}
        />
      );
      apiChange();
      expect(screen.queryByRole('button')).toBeNull();
      expect(onCaptionsAvailable).toHaveBeenLastCalledWith(true);
    });
  });
});

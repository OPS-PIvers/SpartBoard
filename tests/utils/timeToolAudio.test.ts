/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  playTimerAlert,
  resumeAudio,
  getAudioCtx,
} from '@/utils/timeToolAudio';

describe('timeToolAudio', () => {
  let ctx: any;

  beforeEach(() => {
    if (!(window as any).AudioContext) {
      (window as any).AudioContext = class MockAudioContext {
        state = 'suspended';
        currentTime = 100;
        destination = {};
        createOscillator() {
          return {};
        }
        createGain() {
          return {};
        }
        resume() {
          return Promise.resolve();
        }
      };
    }

    ctx = getAudioCtx();

    ctx.createOscillator = vi.fn().mockReturnValue({
      type: 'sine',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    });

    ctx.createGain = vi.fn().mockReturnValue({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    });

    ctx.resume = vi.fn().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('initializes AudioContext', () => {
    expect(ctx).toBeDefined();
  });

  it('resumes audio context if suspended', async () => {
    await resumeAudio();
    expect(ctx.resume).toHaveBeenCalled();
  });

  it('plays Chime sound', () => {
    playTimerAlert('Chime');
    expect(ctx.createOscillator).toHaveBeenCalledTimes(3);
  });

  it('plays Gong sound', () => {
    playTimerAlert('Gong');
    expect(ctx.createOscillator).toHaveBeenCalledTimes(6);
  });

  it('plays Blip sound', () => {
    playTimerAlert('Blip');
    expect(ctx.createOscillator).toHaveBeenCalledTimes(1);
  });

  it('plays Alert sound', () => {
    playTimerAlert('Alert');
    expect(ctx.createOscillator).toHaveBeenCalledTimes(4);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ReadAloudVolume } from '@/components/quiz/readAloud/ReadAloudVolume';
import {
  STUDENT_MUTED_STORAGE_KEY,
  STUDENT_VOLUME_STORAGE_KEY,
  effectiveStudentVolume,
  getStudentVolume,
  resetStudentVolumeForTests,
} from '@/utils/studentAudioVolume';

beforeEach(() => {
  window.localStorage.clear();
  act(() => resetStudentVolumeForTests());
});

describe('ReadAloudVolume', () => {
  it('starts at full volume', () => {
    render(<ReadAloudVolume />);
    expect(screen.getByLabelText('Volume')).toHaveValue('100');
    expect(effectiveStudentVolume()).toBe(1);
  });

  it('sets and remembers the level on this device', () => {
    render(<ReadAloudVolume />);
    fireEvent.change(screen.getByLabelText('Volume'), {
      target: { value: '35' },
    });
    expect(getStudentVolume().level).toBeCloseTo(0.35);
    expect(window.localStorage.getItem(STUDENT_VOLUME_STORAGE_KEY)).toBe(
      '0.35'
    );
    act(() => resetStudentVolumeForTests());
    expect(getStudentVolume().level).toBeCloseTo(0.35);
  });

  it('mutes, unmutes to the last level, and unmutes when dragged up', () => {
    render(<ReadAloudVolume />);
    fireEvent.change(screen.getByLabelText('Volume'), {
      target: { value: '60' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(effectiveStudentVolume()).toBe(0);
    expect(screen.getByLabelText('Volume')).toHaveValue('0');
    expect(window.localStorage.getItem(STUDENT_MUTED_STORAGE_KEY)).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
    expect(effectiveStudentVolume()).toBeCloseTo(0.6);
    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    fireEvent.change(screen.getByLabelText('Volume'), {
      target: { value: '20' },
    });
    expect(effectiveStudentVolume()).toBeCloseTo(0.2);
  });

  it('ignores a stored value outside 0 to 1', () => {
    window.localStorage.setItem(STUDENT_VOLUME_STORAGE_KEY, '7');
    act(() => resetStudentVolumeForTests());
    expect(getStudentVolume().level).toBe(1);
  });
});

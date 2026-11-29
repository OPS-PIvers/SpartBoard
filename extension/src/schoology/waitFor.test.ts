import { afterEach, describe, expect, it, vi } from 'vitest';
import { waitUntil, watchChange } from './waitFor';

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('waitUntil', () => {
  it('resolves at once when the page is ready', async () => {
    document.body.innerHTML = '<table><tr id="n-1"></tr></table>';
    await expect(
      waitUntil(() => !!document.querySelector('tr'), document.body, 1000)
    ).resolves.toBe(true);
  });

  it('waits for rows that arrive later, and gives up at the limit', async () => {
    const later = waitUntil(
      () => !!document.querySelector('tr'),
      document.body,
      5000
    );
    document.body.append(document.createElement('tr'));
    await expect(later).resolves.toBe(true);
    document.body.innerHTML = '';
    vi.useFakeTimers();
    const never = waitUntil(
      () => !!document.querySelector('tr'),
      document.body,
      100
    );
    vi.advanceTimersByTime(101);
    await expect(never).resolves.toBe(false);
  });
});

describe('watchChange', () => {
  it('fires after the value changes and the page goes quiet, until stopped', async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const read = () => document.body.textContent ?? '';
    const stop = watchChange(read, '', document.body, onChange);
    document.body.append(document.createElement('p'));
    await vi.advanceTimersByTimeAsync(400);
    expect(onChange).not.toHaveBeenCalled();
    document.body.textContent = 'new folder';
    await vi.advanceTimersByTimeAsync(400);
    expect(onChange).toHaveBeenCalledOnce();
    stop();
    document.body.textContent = 'another';
    await vi.advanceTimersByTimeAsync(400);
    expect(onChange).toHaveBeenCalledOnce();
  });
});

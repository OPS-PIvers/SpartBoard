import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WeatherDetailsLayout } from './WeatherDetailsPanel';
import type { DetailRow } from './details';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split('.').pop() ?? key }),
}));

const ORONO = { lat: 44.99082, lon: -93.59635 };
const rise = Date.parse('2026-10-27T12:47:00Z');
const set = Date.parse('2026-10-27T23:11:00Z');

const ROWS: DetailRow[] = [
  { field: 'sunrise', value: '7:47', unit: 'AM', time: rise },
  { field: 'sunset', value: '6:11', unit: 'PM', time: set },
  { field: 'windAvg', value: 'ENE 10', unit: 'mph', direction: 67 },
  { field: 'humidity', value: '92', unit: '%' },
  { field: 'moon', value: 'Waning gibbous', phase: 0.55 },
];

describe('WeatherDetailsLayout instruments', () => {
  let box = { width: 900, height: 460 };
  const OriginalObserver = global.ResizeObserver;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-27T18:30:00Z'));
    global.ResizeObserver = class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        this.cb([{ contentRect: box } as ResizeObserverEntry], this);
      }
      unobserve() {
        return undefined;
      }
      disconnect() {
        return undefined;
      }
    };
  });
  afterEach(() => {
    box = { width: 900, height: 460 };
    vi.useRealTimers();
    global.ResizeObserver = OriginalObserver;
  });

  it('gives each reading its own tile and points the wind arrow downwind', () => {
    const { container } = render(
      <WeatherDetailsLayout
        rows={ROWS}
        {...ORONO}
        now={Date.parse('2026-10-27T18:30:00Z')}
        color="#334155"
      >
        <div>face</div>
      </WeatherDetailsLayout>
    );
    for (const field of ['sunrise', 'sunset', 'windAvg', 'humidity', 'moon']) {
      expect(screen.getByTestId(`weather-reading-${field}`)).toBeTruthy();
    }
    expect(screen.queryByTestId('weather-reading-pressure')).toBeNull();
    expect(container.querySelector('g[transform="rotate(247)"]')).toBeTruthy();
    expect(container.textContent).toContain('Waning');
  });

  it.each([
    [650, 390, 'top'],
    [1300, 400, 'side'],
    [520, 760, 'top'],
  ])(
    'picks the arrangement with the biggest readings at %ix%i',
    (w, h, kind) => {
      box = { width: w, height: h };
      render(
        <WeatherDetailsLayout
          rows={ROWS}
          {...ORONO}
          now={Date.parse('2026-10-27T18:30:00Z')}
          color="#334155"
        >
          <div>face</div>
        </WeatherDetailsLayout>
      );
      expect(screen.getByTestId('weather-details').dataset.layout).toBe(kind);
    }
  );

  it('moves the wind direction into the label so the value is the speed', () => {
    render(
      <WeatherDetailsLayout
        rows={ROWS}
        {...ORONO}
        now={Date.parse('2026-10-27T18:30:00Z')}
        color="#334155"
      >
        <div>face</div>
      </WeatherDetailsLayout>
    );
    const wind = screen.getByTestId('weather-reading-windAvg');
    expect(wind.textContent).toContain('windAvg ENE');
    expect(wind.textContent).toContain('10mph');
  });
});

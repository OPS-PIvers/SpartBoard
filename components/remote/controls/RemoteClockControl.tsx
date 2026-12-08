import React, { useState, useEffect } from 'react';
import { WidgetData, ClockConfig } from '@/types';
import { SectionLabel } from '@/components/common/SectionLabel';

interface RemoteClockControlProps {
  widget: WidgetData;
  updateWidget: (id: string, updates: Partial<WidgetData>) => void;
}

const ToggleRow: React.FC<{
  label: string;
  value: boolean;
  onToggle: () => void;
  disabled?: boolean;
}> = ({ label, value, onToggle, disabled = false }) => (
  <button /* no-tour-anchor: phone remote page, never on the board */
    onClick={onToggle}
    disabled={disabled}
    // touch-action:manipulation prevents the 300 ms ghost-click delay on mobile
    // and stops double-fire events that would immediately re-toggle the value.
    style={{ touchAction: 'manipulation' }}
    className={`flex items-center justify-between w-full px-4 py-4 rounded-2xl border transition-all active:scale-95 focus-visible:ring-2 focus-visible:ring-blue-400/60 disabled:opacity-50 disabled:active:scale-100 ${
      value
        ? 'bg-blue-500/20 border-blue-400/60 text-white'
        : 'bg-white/5 border-white/10 text-white/60'
    }`}
    aria-pressed={value}
  >
    <span className="font-bold text-base">{label}</span>
    <div
      className={`w-12 h-6 rounded-full relative transition-colors ${
        value ? 'bg-blue-500' : 'bg-white/20'
      }`}
    >
      <div
        className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${
          value ? 'translate-x-7' : 'translate-x-1'
        }`}
      />
    </div>
  </button>
);

export const RemoteClockControl: React.FC<RemoteClockControlProps> = ({
  widget,
  updateWidget,
}) => {
  const config = widget.config as ClockConfig;

  // Send only the changed field — the context merge handles the rest.
  // This avoids stale full-config spreads when renders are batched.
  const toggle = (field: keyof ClockConfig) =>
    updateWidget(widget.id, {
      config: { [field]: !config[field] },
    });

  // Unset means on; the last of time and date left on can't be turned off.
  const showTime = config.showTime !== false;
  const showDate = config.showDate !== false;
  const toggleShown = (field: 'showTime' | 'showDate') => {
    const on = field === 'showTime' ? showTime : showDate;
    const other = field === 'showTime' ? showDate : showTime;
    if (on && !other) return;
    updateWidget(widget.id, { config: { [field]: !on } });
  };

  // Live time display — ticks so the preview stays current
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const intervalMs = config.showSeconds ? 1000 : 30000;
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [config.showSeconds]);

  const h12 = now.getHours() % 12;
  const hours = config.format24 ? now.getHours() : h12 === 0 ? 12 : h12;
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const dateLabel = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
  const ampm = !config.format24 ? (now.getHours() < 12 ? ' AM' : ' PM') : '';

  return (
    <div className="flex flex-col items-center gap-6 p-6 h-full justify-center">
      <SectionLabel as="div" size="xs" tone="onDark" space="none">
        Clock
      </SectionLabel>

      {/* Live clock preview */}
      {showTime && (
        <div
          className="text-white font-black tabular-nums"
          style={{ fontSize: '3.5rem' }}
        >
          {hours}:{minutes}
          {config.showSeconds && (
            <span className="text-white/50" style={{ fontSize: '2rem' }}>
              :{seconds}
            </span>
          )}
          {ampm && (
            <span className="text-white/50" style={{ fontSize: '1.5rem' }}>
              {ampm}
            </span>
          )}
        </div>
      )}
      {showDate && (
        <div
          className={`font-black ${showTime ? 'text-white/60' : 'text-white'}`}
          style={{ fontSize: showTime ? '1.25rem' : '2.25rem' }}
        >
          {dateLabel}
        </div>
      )}

      <div className="w-full flex flex-col gap-3">
        <ToggleRow
          label="24-Hour Format"
          value={config.format24 ?? false}
          onToggle={() => toggle('format24')}
        />
        <ToggleRow
          label="Show Seconds"
          value={config.showSeconds ?? false}
          onToggle={() => toggle('showSeconds')}
          disabled={!showTime}
        />
        <ToggleRow
          label="Show Time"
          value={showTime}
          onToggle={() => toggleShown('showTime')}
          disabled={showTime && !showDate}
        />
        <ToggleRow
          label="Show Date"
          value={showDate}
          onToggle={() => toggleShown('showDate')}
          disabled={showDate && !showTime}
        />
        <ToggleRow
          label="Glow Effect"
          value={config.glow ?? false}
          onToggle={() => toggle('glow')}
        />
      </div>
    </div>
  );
};

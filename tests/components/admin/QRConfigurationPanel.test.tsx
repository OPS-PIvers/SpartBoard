import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QRConfigurationPanel } from '@/components/admin/QRConfigurationPanel';
import type { QRGlobalConfig } from '@/types';

vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [{ id: 'b1', name: 'Building 1' }],
}));

const saved: { current: QRGlobalConfig } = { current: {} as QRGlobalConfig };

const Harness = () => {
  const [config, setConfig] = useState({} as QRGlobalConfig);
  return (
    <QRConfigurationPanel
      config={config}
      onChange={(next) => {
        saved.current = next;
        setConfig(next);
      }}
    />
  );
};

const type = (label: string, value: string) => {
  const field = screen.getByRole('textbox', { name: label });
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
  return field as HTMLInputElement;
};
const colors = () =>
  Object.values(saved.current.buildingDefaults ?? {}).map((d) => d.qrColor);

describe('QRConfigurationPanel colors', () => {
  it('saves a hex color and drops a color name', () => {
    render(<Harness />);

    type('QR Code Color', '#f00');
    expect(colors()).toEqual(['#f00']);

    const field = type('QR Code Color', 'red');
    expect(colors()).toEqual(['#f00']);
    expect(field.value).toBe('#f00');
  });
});

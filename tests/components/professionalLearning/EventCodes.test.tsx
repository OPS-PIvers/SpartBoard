import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EventCodes } from '@/components/professionalLearning/manage/EventCodes';
import { newModule } from '@/config/professionalLearningModules';

vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  loadEventCodes: vi.fn(),
}));

const module = {
  ...newModule('m1', 'a@orono.k12.mn.us', 'A', 1),
  title: 'Workshop day',
  status: 'published' as const,
  parts: [
    {
      id: 'pd',
      kind: 'event' as const,
      title: 'Morning session',
      requirement: { kind: 'submit' as const },
    },
  ],
};

describe('EventCodes', () => {
  it('shows the check-in code, switches to check-out and makes new codes', async () => {
    const load = vi.fn((_m: string, _p: string, fresh?: boolean) =>
      Promise.resolve(
        fresh
          ? { checkIn: 'NEW234', checkOut: 'NEW789' }
          : { checkIn: 'ABC234', checkOut: 'XYZ789' }
      )
    );
    render(<EventCodes module={module} onClose={vi.fn()} load={load} />);
    expect(await screen.findByText('ABC234')).toBeTruthy();
    expect(load).toHaveBeenCalledWith('m1', 'pd');
    const qr = screen.getByRole<HTMLImageElement>('presentation');
    expect(decodeURIComponent(qr.src)).toContain(
      '/learning?module=m1&code=ABC234'
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Check-out' }));
    expect(screen.getByText('XYZ789')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New codes' }));
    await waitFor(() => expect(screen.getByText('NEW789')).toBeTruthy());
    expect(load).toHaveBeenLastCalledWith('m1', 'pd', true);
  });
});

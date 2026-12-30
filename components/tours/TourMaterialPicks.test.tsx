import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TourMaterial } from '@/types';
import { TourMaterialPicks } from './TourMaterialPicks';

const list = vi.hoisted(() => vi.fn());
vi.mock('./tourMaterialSeed', () => ({ listTeacherMaterials: list }));

const materials: TourMaterial[] = [
  { id: 'm1', kind: 'quiz', source: 'teacher', label: 'Your quiz' },
];

const renderPicks = () =>
  render(
    <TourMaterialPicks
      title="Assign a quiz"
      materials={materials}
      uid="u1"
      onCancel={vi.fn()}
      onStart={vi.fn()}
    />
  );

beforeEach(() => {
  list.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('TourMaterialPicks', () => {
  it('says the items could not be loaded and loads them on Try again', async () => {
    list.mockRejectedValueOnce(new Error('offline'));
    list.mockResolvedValueOnce([{ id: 'q1', title: 'Fractions' }]);
    renderPicks();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your items couldn’t be loaded.'
    );
    expect(screen.queryByText('None in your library yet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Choose…')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('still says when the library is empty', async () => {
    list.mockResolvedValueOnce([]);
    renderPicks();
    expect(
      await screen.findByText('None in your library yet')
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CertificateCheckPage } from '@/components/professionalLearning/check/CertificateCheckPage';
import type { CheckedCertificate } from '@/config/professionalLearningRecords';

vi.mock('@/components/professionalLearning/data/certificates', () => ({
  readCertificate: vi.fn(),
}));

const CERT: CheckedCertificate = {
  participant: 'Tess Teacher',
  title: 'Mandated reporter',
  provider: 'Orono Public Schools',
  hours: 2,
  category: 'C',
  topics: [],
  objective: '',
  sponsor: 'Pat Author',
  completedAt: Date.UTC(2026, 9, 14, 15),
  kind: 'module',
  moduleTitles: [],
};

afterEach(() => window.history.replaceState(null, '', '/'));

describe('CertificateCheckPage', () => {
  it('reads the code in the link and confirms the certificate', async () => {
    window.history.replaceState(null, '', '/learning/check/abcdefghjkmn');
    const read = vi.fn(() => Promise.resolve(CERT));
    render(<CertificateCheckPage read={read} />);
    expect(
      await screen.findByText('This certificate is genuine.')
    ).toBeTruthy();
    expect(read).toHaveBeenCalledWith('ABCDEFGHJKMN');
    expect(screen.getByText('Tess Teacher')).toBeTruthy();
    expect(screen.getByText('Staff development (C)')).toBeTruthy();
    expect(screen.queryByText('Objective')).toBeNull();
  });

  it('says so when no certificate has a typed code, without looking up one that cannot exist', async () => {
    const read = vi.fn(() => Promise.resolve(null));
    render(<CertificateCheckPage read={read} />);
    fireEvent.change(screen.getByLabelText('Certificate code'), {
      target: { value: 'not a code' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByText('No certificate has this code.')).toBeTruthy();
    expect(read).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Certificate code'), {
      target: { value: 'ABCD EFGH JKMP' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(
      await screen.findByText('No certificate has this code.')
    ).toBeTruthy();
    expect(read).toHaveBeenCalledWith('ABCDEFGHJKMP');
    expect(window.location.pathname).toBe('/learning/check/ABCDEFGHJKMP');
  });
});

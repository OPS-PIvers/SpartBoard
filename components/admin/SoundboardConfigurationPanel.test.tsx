import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, beforeEach, afterAll, vi } from 'vitest';
import { SoundboardConfigurationPanel } from './SoundboardConfigurationPanel';
import { SoundboardGlobalConfig } from '@/types';
import { SOUND_LIBRARY } from '@/config/soundLibrary';
import { BUILDINGS, type Building } from '@/config/buildings';

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn().mockReturnValue({ googleAccessToken: 'test-token' }),
}));

const mockUseAdminBuildings = vi.fn<() => Building[]>(() => BUILDINGS);
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

vi.mock('@/utils/soundboardAudioUrl', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/utils/soundboardAudioUrl')>();
  return {
    ...actual,
    fetchDriveAudioBlobUrl: vi
      .fn()
      .mockResolvedValue('blob:http://localhost/fake-audio'),
  };
});

const FAKE_BLOB_URL = 'blob:http://localhost/fake-audio';

const mockPlay = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

const mockPause = vi.fn<() => void>();
const mockAudioConstructor = vi.fn<(src?: string) => void>();

vi.stubGlobal(
  'Audio',
  class {
    constructor(src?: string) {
      mockAudioConstructor(src);
    }

    play(): Promise<void> {
      return mockPlay();
    }

    pause(): void {
      mockPause();
    }

    addEventListener(): void {
      /* noop */
    }
  }
);

describe('SoundboardConfigurationPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('fetches Google Drive audio via the authenticated API before test playback', async () => {
    const config: SoundboardGlobalConfig = {
      customLibrarySounds: [
        {
          id: 'drive-sound-1',
          label: 'Drive Chime',
          url: 'https://drive.google.com/file/d/1EjE5Dnmrx2H8um03srzcoMm1LCdtO8Xp/view?usp=sharing',
          color: '#6366f1',
        },
      ],
      buildingDefaults: {
        'schumann-elementary': {
          availableSounds: [],
          enabledLibrarySoundIds: [],
          enabledCustomSoundIds: ['drive-sound-1'],
        },
      },
    };

    render(<SoundboardConfigurationPanel config={config} onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /test/i }));

    await waitFor(() => {
      expect(mockAudioConstructor).toHaveBeenCalledWith(FAKE_BLOB_URL);
      expect(mockPlay).toHaveBeenCalled();
    });
  });

  it('toggles a library sound across all buildings in a single onChange call', () => {
    const handleChange = vi.fn();
    const targetSoundId = SOUND_LIBRARY[0].id;

    const config: SoundboardGlobalConfig = {
      customLibrarySounds: [],
      buildingDefaults: {},
    };

    render(
      <SoundboardConfigurationPanel config={config} onChange={handleChange} />
    );

    const allButtons = screen.getAllByRole('button', { name: 'All' });
    fireEvent.click(allButtons[0]);

    expect(handleChange).toHaveBeenCalledTimes(1);

    const nextConfig = handleChange.mock.calls[0][0] as SoundboardGlobalConfig;
    BUILDINGS.forEach((building) => {
      expect(
        nextConfig.buildingDefaults?.[building.id]?.enabledLibrarySoundIds
      ).toContain(targetSoundId);
    });
  });

  it('finds a buildingDefaults entry keyed by the canonical id when the org building record resolves to a legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValueOnce([
      {
        id: 'schumann-elementary',
        name: 'Schumann Elementary',
        gradeLevels: ['k-2'],
        gradeLabel: 'K-2',
      },
    ]);
    const targetSoundId = SOUND_LIBRARY[0].id;

    const config: SoundboardGlobalConfig = {
      customLibrarySounds: [],
      buildingDefaults: {
        schumann: {
          availableSounds: [],
          enabledLibrarySoundIds: [targetSoundId],
          enabledCustomSoundIds: [],
        },
      },
    };

    render(<SoundboardConfigurationPanel config={config} onChange={vi.fn()} />);

    const gradeBandButton = screen.getAllByRole('button', { name: 'K-2' })[0];
    expect(gradeBandButton.className).toContain('bg-brand-blue-primary');
  });

  it('saves a per-building sound toggle under the canonical building id, not the legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValueOnce([
      {
        id: 'schumann-elementary',
        name: 'Schumann Elementary',
        gradeLevels: ['k-2'],
        gradeLabel: 'K-2',
      },
    ]);
    const targetSoundId = SOUND_LIBRARY[0].id;
    const handleChange = vi.fn();

    const config: SoundboardGlobalConfig = {
      customLibrarySounds: [],
      buildingDefaults: {},
    };

    render(
      <SoundboardConfigurationPanel config={config} onChange={handleChange} />
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'K-2' })[0]);

    expect(handleChange).toHaveBeenCalledTimes(1);
    const nextConfig = handleChange.mock.calls[0][0] as SoundboardGlobalConfig;
    expect(
      nextConfig.buildingDefaults?.schumann?.enabledLibrarySoundIds
    ).toContain(targetSoundId);
    expect(
      nextConfig.buildingDefaults?.['schumann-elementary']
    ).toBeUndefined();
  });
});

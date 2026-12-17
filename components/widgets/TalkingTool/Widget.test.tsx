import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { TalkingToolWidget } from './Widget';
import { WidgetData, FeaturePermission } from '@/types';
import { useAuth } from '@/context/useAuth';
import { AuthContextType } from '@/context/AuthContextValue';

// Mock useAuth
vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(),
}));

const mockUpdateWidget = vi.fn();
vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({ updateWidget: mockUpdateWidget }),
}));

const mockWidget: WidgetData = {
  id: 'test-widget',
  type: 'talking-tool',
  x: 0,
  y: 0,
  w: 500,
  h: 450,
  z: 1,
  flipped: false,
  config: {},
};

const mockAuthContext = (
  overrides: Partial<AuthContextType> = {}
): AuthContextType => ({
  user: null,
  googleAccessToken: null,
  loading: false,
  isAdmin: false,
  userRoles: null,
  appSettings: null,
  featurePermissions: [],
  featurePermissionsLoaded: true,
  globalPermissions: [],
  globalPermissionsLoaded: true,
  updateAppSettings: () => Promise.resolve(),
  canAccessWidget: () => true,
  canAccessFeature: () => false,
  userTier: 'free',
  getAssignmentMode: () => 'submissions',
  canAccessQuizMediaResponse: () => false,
  signInWithGoogle: async () => {
    /* mock */
  },
  signOut: async () => {
    /* mock */
  },
  selectedBuildings: [],
  userGradeLevels: [],
  gradesTaught: null,
  subjectsTaught: [],
  effectiveGrades: [],
  buildingGrades: [],
  updateTeachingProfile: async () => {
    /* mock */
  },
  setSelectedBuildings: async () => {
    /* mock */
  },
  language: 'en',
  setLanguage: async () => {
    /* mock */
  },
  refreshGoogleToken: () => Promise.resolve(null),
  connectGoogleDrive: () => Promise.resolve(),
  offlineGrantMissing: false,
  offlineGrantPresent: false,
  captureOfflineGrant: () => Promise.resolve(false),
  ensureGoogleScope: () => Promise.resolve(null),
  disconnectGoogleDrive: async () => {
    /* mock */
  },
  savedWidgetConfigs: {},
  saveWidgetConfig: () => {
    /* mock */
  },
  saveWidgetDefault: () => {
    /* mock */
  },
  savedWidgetPresets: {},
  saveWidgetPreset: () => {
    /* mock */
  },
  customMaterials: [],
  saveCustomMaterials: async () => {
    /* mock */
  },
  materialsPreferences: {},
  saveMaterialsPreferences: () => {
    /* mock */
  },
  penColors: null,
  savePenColors: () => {
    /* mock */
  },
  profileLoaded: true,
  setupCompleted: true,
  completeSetup: async () => {
    /* mock */
  },
  disableCloseConfirmation: false,
  remoteControlEnabled: true,
  dockPosition: 'bottom',
  settingsDrawerWidth: 400,
  updateUserPreference: async () => {
    /* mock */
  },
  quizMonitorColorsEnabled: true,
  quizMonitorScoreDisplay: 'percent',
  quizGraderMode: 'question',
  quizGraderAutoAdvance: true,
  rubricLevelOrder: 'high-first',
  rubricAutoAdvance: false,
  rubricOpenNext: true,
  spartyEnabled: true,
  alignmentGuidesEnabled: false,
  spellCheckEnabled: true,
  updateAccountPreferences: async () => {
    /* mock */
  },
  lastActiveCollectionId: undefined,
  lastBoardIdByCollection: undefined,
  orgId: null,
  roleId: null,
  isStudentRole: false,
  accessDeactivated: false,
  roleUnconfirmed: false,
  roleResolved: true,
  buildingIds: [],
  orgBuildings: [],
  orgBuildingsLoaded: true,
  hasOrg: false,
  isExternalUser: false,
  favoriteBackgrounds: [],
  recentBackgrounds: [],
  toggleFavoriteBackground: async () => {
    /* mock */
  },
  recordRecentBackground: async () => {
    /* mock */
  },
  ...overrides,
});

describe('TalkingToolWidget', () => {
  it('renders correctly and defaults to "Listen Closely" tab', () => {
    vi.mocked(useAuth).mockReturnValue(mockAuthContext());

    render(<TalkingToolWidget widget={mockWidget} />);

    // Check if the title "Listen Closely" is visible in the main content
    expect(
      screen.getByText('Listen Closely', { selector: 'h3' })
    ).toBeInTheDocument();

    // Check if a specific stem from "Listen Closely" is visible
    expect(screen.getByText(/What do you mean by/)).toBeInTheDocument();
  });

  it('scales the stem pane with the window text size', () => {
    vi.mocked(useAuth).mockReturnValue(mockAuthContext());

    render(
      <TalkingToolWidget widget={{ ...mockWidget, baseTextSize: 'xl' }} />
    );

    const pane = screen.getByText('Listen Closely', { selector: 'h3' })
      .parentElement?.parentElement;
    expect(pane?.style.fontSize).toContain('var(--widget-text-scale, 1)');
  });

  it('switches tabs when a sidebar button is clicked', () => {
    vi.mocked(useAuth).mockReturnValue(mockAuthContext());

    render(<TalkingToolWidget widget={mockWidget} />);

    // Find and click the "Share What You Think" button in the sidebar
    const shareButton = screen.getByText('Share What You Think');
    fireEvent.click(shareButton);

    // Check if the title "Share What You Think" is now visible in the main content
    expect(
      screen.getByText('Share What You Think', { selector: 'h3' })
    ).toBeInTheDocument();

    // Check if a specific stem from "Share What You Think" is visible
    expect(
      screen.getByText(/I think ________ because ________./)
    ).toBeInTheDocument();
  });

  it('resyncs the active tab when the admin removes the currently selected category', () => {
    vi.mocked(useAuth).mockReturnValue(mockAuthContext());

    const { rerender } = render(<TalkingToolWidget widget={mockWidget} />);

    // Select the "Share What You Think" tab
    fireEvent.click(screen.getByText('Share What You Think'));
    expect(
      screen.getByText('Share What You Think', { selector: 'h3' })
    ).toBeInTheDocument();

    // Admin live-updates feature permissions, dropping the "share" category
    vi.mocked(useAuth).mockReturnValue(
      mockAuthContext({
        featurePermissions: [
          {
            widgetType: 'talking-tool',
            accessLevel: 'public',
            betaUsers: [],
            enabled: true,
            config: {
              categories: [
                {
                  id: 'listen',
                  label: 'Listen Closely',
                  color: '#008ab6',
                  icon: 'Ear',
                  stems: [{ id: 'l1', text: 'What do you mean by ________?' }],
                },
                {
                  id: 'support',
                  label: 'Support What You Say',
                  color: '#5aafd1',
                  icon: 'BookOpen',
                  stems: [{ id: 'su1', text: 'In the text, ________.' }],
                },
              ],
            },
          },
        ] as FeaturePermission[],
      })
    );
    rerender(<TalkingToolWidget widget={mockWidget} />);

    // Content falls back to the first remaining category
    expect(
      screen.getByText('Listen Closely', { selector: 'h3' })
    ).toBeInTheDocument();

    // The sidebar button for that same category must be the one highlighted as active
    const listenButton = screen
      .getByText('Listen Closely', {
        selector: 'span',
      })
      .closest('button');
    expect(listenButton).not.toBeNull();
    expect(listenButton?.style.backgroundColor).toBe('rgb(0, 138, 182)');
    expect(listenButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders custom categories from global config', () => {
    vi.mocked(useAuth).mockReturnValue(
      mockAuthContext({
        featurePermissions: [
          {
            widgetType: 'talking-tool',
            accessLevel: 'public',
            betaUsers: [],
            enabled: true,
            config: {
              categories: [
                {
                  id: 'custom',
                  label: 'Custom Category',
                  color: '#ff0000',
                  icon: 'Star',
                  stems: [{ id: 'c1', text: 'Custom stem 1' }],
                },
              ],
            },
          },
        ] as FeaturePermission[],
      })
    );

    render(<TalkingToolWidget widget={mockWidget} />);

    expect(
      screen.getByText('Custom Category', { selector: 'h3' })
    ).toBeInTheDocument();
    expect(screen.getByText('Custom stem 1')).toBeInTheDocument();
  });

  describe('building content set', () => {
    const withSet = (
      overrides: Partial<AuthContextType> = {}
    ): AuthContextType =>
      mockAuthContext({
        canAccessFeature: () => true,
        selectedBuildings: ['schumann'],
        featurePermissions: [
          {
            widgetType: 'talking-tool',
            accessLevel: 'public',
            betaUsers: [],
            enabled: true,
            config: {
              buildingContent: {
                'schumann-elementary': {
                  starters: [{ id: 'a', text: 'I agree because ________.' }],
                  signals: [
                    {
                      id: 'g1',
                      label: 'Agreeing',
                      imageUrl: 'https://example.test/agree.png',
                    },
                    { id: 'g2', label: 'Adding on' },
                  ],
                },
              },
            },
          },
        ] as FeaturePermission[],
        ...overrides,
      });

    it('shows the signal cards and starters for a building with a set', () => {
      vi.mocked(useAuth).mockReturnValue(withSet());

      render(<TalkingToolWidget widget={mockWidget} />);

      expect(screen.getByText('Agreeing')).toBeInTheDocument();
      expect(screen.getByText('Adding on')).toBeInTheDocument();
      expect(screen.getByText(/I agree because/)).toBeInTheDocument();
      expect(screen.queryByText('Listen Closely')).not.toBeInTheDocument();
    });

    it('draws each underscore run as one blank instead of characters', () => {
      vi.mocked(useAuth).mockReturnValue(withSet());

      render(<TalkingToolWidget widget={mockWidget} />);

      const row = screen.getByText(/I agree because/).closest('li');
      expect(row?.textContent).not.toContain('_');
      expect(row?.querySelectorAll('[aria-hidden="true"]').length).toBe(1);
    });

    it('puts a starter picture before its sentence', () => {
      vi.mocked(useAuth).mockReturnValue(
        withSet({
          featurePermissions: [
            {
              widgetType: 'talking-tool',
              accessLevel: 'public',
              betaUsers: [],
              enabled: true,
              config: {
                buildingContent: {
                  schumann: {
                    starters: [
                      {
                        id: 'a',
                        text: 'I think ________.',
                        imageUrl: 'https://example.test/think.png',
                      },
                    ],
                    signals: [],
                  },
                },
              },
            },
          ] as FeaturePermission[],
        })
      );

      render(<TalkingToolWidget widget={mockWidget} />);

      const row = screen.getByText(/I think/).closest('li') as HTMLElement;
      expect(row.firstElementChild?.querySelector('img')).not.toBeNull();
    });

    it('shows only the starters or only the signals when toggled', () => {
      vi.mocked(useAuth).mockReturnValue(withSet());
      const { rerender } = render(
        <TalkingToolWidget
          widget={{ ...mockWidget, config: { discourseView: 'starters' } }}
        />
      );
      expect(screen.getByText(/I agree because/)).toBeInTheDocument();
      expect(screen.queryByText('Agreeing')).not.toBeInTheDocument();

      rerender(
        <TalkingToolWidget
          widget={{ ...mockWidget, config: { discourseView: 'signals' } }}
        />
      );
      expect(screen.getByText('Agreeing')).toBeInTheDocument();
      expect(screen.queryByText(/I agree because/)).not.toBeInTheDocument();
    });

    it('turns a section off from its toggle chip', () => {
      vi.mocked(useAuth).mockReturnValue(withSet());
      mockUpdateWidget.mockClear();

      render(<TalkingToolWidget widget={mockWidget} />);
      fireEvent.click(screen.getByRole('button', { name: 'Signals' }));

      expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
        config: { discourseView: 'starters' },
      });
    });

    it('turns a hidden section back on', () => {
      vi.mocked(useAuth).mockReturnValue(withSet());
      mockUpdateWidget.mockClear();

      render(
        <TalkingToolWidget
          widget={{ ...mockWidget, config: { discourseView: 'starters' } }}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Signals' }));

      expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
        config: { discourseView: 'both' },
      });
    });

    it('never turns the last visible section off', () => {
      vi.mocked(useAuth).mockReturnValue(withSet());
      mockUpdateWidget.mockClear();

      render(
        <TalkingToolWidget
          widget={{ ...mockWidget, config: { discourseView: 'starters' } }}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Starters' }));

      expect(mockUpdateWidget).not.toHaveBeenCalled();
    });

    it('keeps the Arts & Letters tabs when the flag is off', () => {
      vi.mocked(useAuth).mockReturnValue(
        withSet({ canAccessFeature: () => false })
      );

      render(<TalkingToolWidget widget={mockWidget} />);

      expect(
        screen.getByText('Listen Closely', { selector: 'h3' })
      ).toBeInTheDocument();
      expect(screen.queryByText('Agreeing')).not.toBeInTheDocument();
    });

    it('shows the restyled Arts & Letters face for a building without a set', () => {
      vi.mocked(useAuth).mockReturnValue(
        withSet({ selectedBuildings: ['high'] })
      );

      render(<TalkingToolWidget widget={mockWidget} />);

      expect(
        screen.getByRole('button', { name: /Listen Closely/ })
      ).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByText('Agreeing')).not.toBeInTheDocument();
    });
  });

  describe('a building with its own Arts & Letters stems', () => {
    it("shows that building's categories instead of the shared ones", () => {
      vi.mocked(useAuth).mockReturnValue(
        mockAuthContext({
          canAccessFeature: () => true,
          selectedBuildings: ['intermediate'],
          featurePermissions: [
            {
              widgetType: 'talking-tool',
              accessLevel: 'public',
              betaUsers: [],
              enabled: true,
              config: {
                buildingContent: {
                  intermediate: {
                    starters: [],
                    signals: [],
                    categories: [
                      {
                        id: 'own',
                        label: 'Our stems',
                        color: '#008ab6',
                        icon: 'Ear',
                        stems: [{ id: 'o1', text: 'We noticed ________.' }],
                      },
                    ],
                  },
                },
              },
            },
          ] as FeaturePermission[],
        })
      );

      render(<TalkingToolWidget widget={mockWidget} />);

      expect(
        screen.getByRole('button', { name: /Our stems/ })
      ).toBeInTheDocument();
      expect(screen.getByText(/We noticed/)).toBeInTheDocument();
      expect(screen.queryByText(/Listen Closely/)).not.toBeInTheDocument();
    });
  });

  describe('restyled Arts & Letters face', () => {
    const withCategories = (
      stems: { id: string; text: string; imageUrl?: string }[]
    ) =>
      mockAuthContext({
        canAccessFeature: () => true,
        featurePermissions: [
          {
            widgetType: 'talking-tool',
            accessLevel: 'public',
            betaUsers: [],
            enabled: true,
            config: {
              categories: [
                {
                  id: 'c1',
                  label: 'Listen',
                  color: '#008ab6',
                  icon: 'Ear',
                  stems,
                },
                {
                  id: 'c2',
                  label: 'Share',
                  color: '#d97706',
                  icon: 'MessageSquare',
                  stems: [{ id: 's9', text: 'I think ________.' }],
                },
              ],
            },
          },
        ] as FeaturePermission[],
      });

    it('lists the stems of the first category with clean blanks', () => {
      vi.mocked(useAuth).mockReturnValue(
        withCategories([{ id: 's1', text: 'What do you mean by ________?' }])
      );

      render(<TalkingToolWidget widget={mockWidget} />);

      const row = screen.getByText(/What do you mean by/).closest('li');
      expect(row?.textContent).not.toContain('_');
      expect(row?.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
    });

    it('switches category from its chip', () => {
      vi.mocked(useAuth).mockReturnValue(
        withCategories([{ id: 's1', text: 'What do you mean?' }])
      );

      render(<TalkingToolWidget widget={mockWidget} />);
      fireEvent.click(screen.getByRole('button', { name: /Share/ }));

      expect(screen.getByText(/I think/)).toBeInTheDocument();
      expect(screen.queryByText('What do you mean?')).not.toBeInTheDocument();
    });

    it('puts an optional stem picture before the sentence', () => {
      vi.mocked(useAuth).mockReturnValue(
        withCategories([
          {
            id: 's1',
            text: 'Tell me more.',
            imageUrl: 'https://example.test/more.png',
          },
        ])
      );

      render(<TalkingToolWidget widget={mockWidget} />);

      const row = screen
        .getByText('Tell me more.')
        .closest('li') as HTMLElement;
      const img = row.querySelector('img') as HTMLElement;
      expect(img).toHaveAttribute('src', 'https://example.test/more.png');
      expect(
        img.compareDocumentPosition(screen.getByText('Tell me more.')) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });
  });
});

import type { ContextType } from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach, Mock } from 'vitest';
import { useTranslation } from 'react-i18next';
import { QRWidget } from './Widget';
import { QRDestinationField, QRTextSyncField } from './settingsFields';
import { WidgetData, QRConfig } from '@/types';
import { useDashboard } from '@/context/useDashboard';
import { useFeaturePermissions } from '@/hooks/useFeaturePermissions';
import { useAuth } from '@/context/useAuth';
import { AuthContext } from '@/context/AuthContextValue';
import { publishWidgetShareLink } from '@/utils/widgetShareLinks';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: vi.fn(),
}));

vi.mock('@/hooks/useFeaturePermissions', () => ({
  useFeaturePermissions: vi.fn(),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(),
}));

const mockUpdateWidget = vi.fn();
const mockActiveDashboard = {
  widgets: [] as WidgetData[],
};

const createMockWidget = (config: Partial<QRConfig> = {}): WidgetData => ({
  id: 'test-widget-id',
  type: 'qr',
  x: 0,
  y: 0,
  w: 2,
  h: 2,
  z: 1,
  flipped: false,
  config: {
    url: 'https://example.com',
    ...config,
  },
});

describe('QRWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveDashboard.widgets = [];
    (useDashboard as Mock).mockReturnValue({
      activeDashboard: mockActiveDashboard,
      updateWidget: mockUpdateWidget,
    });
    (useFeaturePermissions as Mock).mockReturnValue({
      subscribeToPermission: vi.fn(
        (_type: string, callback: (p: unknown) => void) => {
          callback(null);
          return vi.fn();
        }
      ),
    });
    (useAuth as Mock).mockReturnValue({
      selectedBuildings: ['building-1'],
    });
  });

  it('renders with default URL provided in config', () => {
    const widget = createMockWidget();
    render(<QRWidget widget={widget} />);

    const img = screen.getByAltText('QR Code');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute(
      'src',
      expect.stringContaining(encodeURIComponent('https://example.com'))
    );
    expect(screen.queryByText('https://example.com')).not.toBeInTheDocument();
  });

  it('renders with fallback URL when config.url is missing', () => {
    const widget = createMockWidget({ url: undefined });
    render(<QRWidget widget={widget} />);

    const fallbackUrl = 'https://google.com';
    const img = screen.getByAltText('QR Code');
    expect(img).toHaveAttribute(
      'src',
      expect.stringContaining(encodeURIComponent(fallbackUrl))
    );
    expect(screen.queryByText(fallbackUrl)).not.toBeInTheDocument();
  });

  it('shows the URL when showUrl is enabled', () => {
    const url = 'https://vitest.dev';
    const widget = createMockWidget({ url, showUrl: true });
    render(<QRWidget widget={widget} />);

    expect(screen.getByText(url)).toBeInTheDocument();
  });

  it('applies global building defaults (url, color, bgcolor) when widget config lacks them', () => {
    (useFeaturePermissions as Mock).mockReturnValue({
      subscribeToPermission: vi.fn(
        (_type: string, callback: (p: unknown) => void) => {
          callback({
            config: {
              buildingDefaults: {
                'building-1': {
                  defaultUrl: 'https://school.edu',
                  qrColor: '#123456',
                  qrBgColor: '#abcdef',
                },
              },
            },
          });
          return vi.fn();
        }
      ),
    });

    const widget = createMockWidget({ url: undefined });
    render(<QRWidget widget={widget} />);

    const img = screen.getByAltText('QR Code');
    expect(img).toHaveAttribute(
      'src',
      expect.stringContaining(encodeURIComponent('https://school.edu'))
    );
    expect(img).toHaveAttribute('src', expect.stringContaining('color=123456'));
    expect(img).toHaveAttribute(
      'src',
      expect.stringContaining('bgcolor=abcdef')
    );
    expect(screen.queryByText('https://school.edu')).not.toBeInTheDocument();
  });

  it('draws a three digit color instead of falling back', () => {
    const widget = createMockWidget({ qrColor: '#f00', qrBgColor: '#abc' });
    render(<QRWidget widget={widget} />);

    const img = screen.getByAltText('QR Code');
    expect(img).toHaveAttribute('src', expect.stringContaining('color=ff0000'));
    expect(img).toHaveAttribute(
      'src',
      expect.stringContaining('bgcolor=aabbcc')
    );
  });

  it('falls back to default colors for invalid hex codes in admin config', () => {
    (useFeaturePermissions as Mock).mockReturnValue({
      subscribeToPermission: vi.fn(
        (_type: string, callback: (p: unknown) => void) => {
          callback({
            config: {
              buildingDefaults: {
                'building-1': {
                  qrColor: 'red', // Invalid hex
                  qrBgColor: '#12',
                },
              },
            },
          });
          return vi.fn();
        }
      ),
    });

    const widget = createMockWidget();
    render(<QRWidget widget={widget} />);

    const img = screen.getByAltText('QR Code');
    expect(img).toHaveAttribute('src', expect.stringContaining('color=000000'));
    expect(img).toHaveAttribute(
      'src',
      expect.stringContaining('bgcolor=ffffff')
    );
  });

  it('shows linked badge when synced', () => {
    const widget = createMockWidget({ syncWithTextWidget: true });
    render(<QRWidget widget={widget} />);

    expect(screen.getByText('Linked')).toBeInTheDocument();
  });

  it('does not show linked badge when not synced', () => {
    const widget = createMockWidget({ syncWithTextWidget: false });
    render(<QRWidget widget={widget} />);

    expect(screen.queryByText('Linked')).not.toBeInTheDocument();
  });

  it('renders synced URL from Text Widget without writing to Firestore', () => {
    const targetText = 'https://synced-from-text.example';
    mockActiveDashboard.widgets = [
      {
        id: 'text-widget-1',
        type: 'text',
        config: { content: targetText },
      } as WidgetData,
    ];

    const widget = createMockWidget({
      syncWithTextWidget: true,
      url: 'https://stale-stored.example',
    });

    render(<QRWidget widget={widget} />);

    const img = screen.getByAltText('QR Code');
    expect(img).toHaveAttribute(
      'src',
      expect.stringContaining(encodeURIComponent(targetText))
    );
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('reflects updated Text Widget content without writing to Firestore', () => {
    const initialText = 'https://initial.example';
    mockActiveDashboard.widgets = [
      {
        id: 'text-widget-1',
        type: 'text',
        config: { content: initialText },
      } as WidgetData,
    ];

    const widget = createMockWidget({
      syncWithTextWidget: true,
      url: 'https://stored-but-ignored.example',
    });

    const { rerender } = render(<QRWidget widget={widget} />);
    expect(screen.getByAltText('QR Code')).toHaveAttribute(
      'src',
      expect.stringContaining(encodeURIComponent(initialText))
    );
    expect(mockUpdateWidget).not.toHaveBeenCalled();

    const updatedText = 'https://updated.example';
    mockActiveDashboard.widgets = [
      {
        id: 'text-widget-1',
        type: 'text',
        config: { content: updatedText },
      } as WidgetData,
      {
        id: 'clock-widget-1',
        type: 'clock',
        config: {},
      } as WidgetData,
    ];
    (useDashboard as Mock).mockReturnValue({
      activeDashboard: mockActiveDashboard,
      updateWidget: mockUpdateWidget,
    });
    rerender(<QRWidget widget={widget} />);

    expect(screen.getByAltText('QR Code')).toHaveAttribute(
      'src',
      expect.stringContaining(encodeURIComponent(updatedText))
    );
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });
});

const QRSettings = ({ widget }: { widget: WidgetData }) => {
  const { updateWidget } = useDashboard();
  const { t } = useTranslation();
  const config = widget.config as QRConfig;
  const updateConfig = (patch: Record<string, unknown>) =>
    updateWidget(widget.id, { config: { ...config, ...patch } });
  const baseCtx = {
    config: config as Record<string, unknown>,
    widget,
    isAdmin: false,
    canAccessFeature: () => false,
    t,
    updateConfig,
    describedBy: undefined,
  };

  return (
    <div className="space-y-4">
      <label id="qr-test-url-label" className="text-xs font-semibold">
        {t('widgetSettings.qr.destinationUrl')}
      </label>
      <QRDestinationField
        ctx={{
          ...baseCtx,
          id: 'qr-test-url',
          labelId: 'qr-test-url-label',
        }}
      />
      <span id="qr-test-sync-label" className="sr-only">
        {t('widgetSettings.qr.linkRepeater')}
      </span>
      <QRTextSyncField
        ctx={{
          ...baseCtx,
          id: 'qr-test-sync',
          labelId: 'qr-test-sync-label',
        }}
      />
    </div>
  );
};

describe('QRSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveDashboard.widgets = [];
    (useDashboard as Mock).mockReturnValue({
      activeDashboard: mockActiveDashboard,
      updateWidget: mockUpdateWidget,
    });
  });

  it('updates URL when input changes', () => {
    const widget = createMockWidget();
    render(<QRSettings widget={widget} />);

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'https://new-url.com' } });

    expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget-id', {
      config: expect.objectContaining({
        url: 'https://new-url.com',
      }) as unknown,
    });
  });

  it('disables input when synced', () => {
    const widget = createMockWidget({ syncWithTextWidget: true });
    render(<QRSettings widget={widget} />);

    const input = screen.getByRole('textbox');
    expect(input).toBeDisabled();
  });

  it('toggles sync setting', () => {
    const widget = createMockWidget({ syncWithTextWidget: false });
    render(<QRSettings widget={widget} />);

    fireEvent.click(
      screen.getByRole('switch', { name: 'Sync with Text widget' })
    );

    expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget-id', {
      config: expect.objectContaining({ syncWithTextWidget: true }) as unknown,
    });
  });

  it('shows warning when synced but no text widget exists', () => {
    mockActiveDashboard.widgets = [];
    const widget = createMockWidget({ syncWithTextWidget: true });
    render(<QRSettings widget={widget} />);

    expect(screen.getByText(/No Text Widget found/i)).toBeInTheDocument();
  });

  it('shows the live synced text content in the disabled input when sync is on', () => {
    const syncedText = 'https://from-text-widget.example';
    mockActiveDashboard.widgets = [
      {
        id: 'text-widget-1',
        type: 'text',
        config: { content: syncedText },
      } as WidgetData,
    ];
    const widget = createMockWidget({
      syncWithTextWidget: true,
      url: 'https://stale-stored.example',
    });
    render(<QRSettings widget={widget} />);

    const input = screen.getByRole('textbox');
    expect(input).toBeDisabled();
    expect(input).toHaveValue(syncedText);
  });
  describe('with Connections on', () => {
    const textWidget = {
      id: 'text-widget-1',
      type: 'text',
      config: { content: 'https://from-text.example' },
    } as WidgetData;
    const urlOf = () => screen.getByAltText('QR Code').getAttribute('src');
    const renderWithConnections = (widget: WidgetData) =>
      render(
        <AuthContext.Provider
          value={
            {
              canAccessFeature: () => true,
            } as unknown as ContextType<typeof AuthContext>
          }
        >
          <QRWidget widget={widget} />
        </AuthContext.Provider>
      );

    it('still follows Text through the old toggle on an unmigrated widget', () => {
      mockActiveDashboard.widgets = [textWidget];
      renderWithConnections(createMockWidget({ syncWithTextWidget: true }));
      expect(urlOf()).toContain(
        encodeURIComponent('https://from-text.example')
      );
    });

    it('treats the old toggle as off with no Text widget, so the URL stays editable', () => {
      mockActiveDashboard.widgets = [];
      renderWithConnections(createMockWidget({ syncWithTextWidget: true }));
      expect(urlOf()).toContain(encodeURIComponent('https://example.com'));
      expect(screen.queryByText('Linked')).not.toBeInTheDocument();
    });

    it('shows the settings URL box enabled for an unconverted sync with no Text widget', () => {
      mockActiveDashboard.widgets = [];
      render(
        <AuthContext.Provider
          value={
            {
              canAccessFeature: () => true,
            } as unknown as ContextType<typeof AuthContext>
          }
        >
          <QRSettings widget={createMockWidget({ syncWithTextWidget: true })} />
        </AuthContext.Provider>
      );
      expect(screen.getByRole('textbox')).not.toBeDisabled();
    });

    it('ignores the old toggle once the widget is migrated', () => {
      mockActiveDashboard.widgets = [textWidget];
      renderWithConnections(
        createMockWidget({
          syncWithTextWidget: true,
          legacyConnectionsMigrated: true,
        } as Partial<QRConfig>)
      );
      expect(urlOf()).toContain(encodeURIComponent('https://example.com'));
    });

    describe('following an Activity Wall', () => {
      const wall = { id: 'wall-1', type: 'activity-wall', config: {} };
      const follow = {
        id: 'c1',
        kind: 'follow',
        leaderId: 'wall-1',
        followerId: 'test-widget-id',
      };
      const qr = createMockWidget({ url: 'https://spawned.example' });
      const wallPublisher = Symbol('wall');

      beforeEach(() => {
        mockActiveDashboard.widgets = [wall as WidgetData, qr, textWidget];
        (mockActiveDashboard as { connections?: unknown[] }).connections = [
          follow,
        ];
      });
      afterEach(() => {
        publishWidgetShareLink('wall-1', wallPublisher, undefined);
        delete (mockActiveDashboard as { connections?: unknown[] }).connections;
      });

      it("shows the wall's current link and updates when it changes", () => {
        publishWidgetShareLink(
          'wall-1',
          wallPublisher,
          'https://wall.example/a'
        );
        renderWithConnections(qr);
        expect(urlOf()).toContain(encodeURIComponent('https://wall.example/a'));
        expect(screen.queryByText('Linked')).not.toBeInTheDocument();

        act(() =>
          publishWidgetShareLink(
            'wall-1',
            wallPublisher,
            'https://wall.example/b'
          )
        );
        expect(urlOf()).toContain(encodeURIComponent('https://wall.example/b'));
      });

      it('keeps its own link while the wall has none, and never reads a Text widget', () => {
        renderWithConnections(qr);
        expect(urlOf()).toContain(
          encodeURIComponent('https://spawned.example')
        );
      });

      it('ignores the connection while Connections is off', () => {
        publishWidgetShareLink(
          'wall-1',
          wallPublisher,
          'https://wall.example/a'
        );
        render(<QRWidget widget={qr} />);
        expect(urlOf()).toContain(
          encodeURIComponent('https://spawned.example')
        );
      });
    });
  });
});

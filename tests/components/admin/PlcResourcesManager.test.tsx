import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PlcResourcesManager } from '@/components/admin/PlcResourcesManager/PlcResourcesManager';
import { usePlcResources } from '@/hooks/usePlcResources';

const { mockShowConfirm, mockShowPrompt } = vi.hoisted(() => ({
  mockShowConfirm: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  mockShowPrompt: vi.fn<(...args: unknown[]) => Promise<string | null>>(),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showConfirm: mockShowConfirm,
    showPrompt: mockShowPrompt,
    showAlert: vi.fn(),
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) =>
      _k.startsWith('plcDashboard.resources.kindBadge.')
        ? `[${o?.defaultValue}]`
        : (o?.defaultValue ?? _k),
  }),
}));

const mockCreateResource = vi.fn();
const mockUpdateResource = vi.fn();
const mockDeleteResource = vi.fn();

vi.mock('@/hooks/usePlcResources', () => ({
  usePlcResources: vi.fn(() => ({
    resources: [],
    loading: false,
    error: null,
    createResource: mockCreateResource,
    updateResource: mockUpdateResource,
    deleteResource: mockDeleteResource,
  })),
}));

vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: vi.fn(() => ({
    plcs: [
      { id: 'plc-a', name: 'ELA PLC' },
      { id: 'plc-b', name: 'Math PLC' },
    ],
    loading: false,
  })),
}));

const mockAddToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mockAddToast }),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ isAdmin: false, orgId: null }),
}));

describe('PlcResourcesManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateResource.mockResolvedValue('new-res-id');
    mockUpdateResource.mockResolvedValue(undefined);
    mockDeleteResource.mockResolvedValue(undefined);
    vi.mocked(usePlcResources).mockReturnValue({
      resources: [],
      loading: false,
      error: null,
      createResource: mockCreateResource,
      updateResource: mockUpdateResource,
      deleteResource: mockDeleteResource,
    });
  });

  it('renders the manager title and Add Resource button', () => {
    render(<PlcResourcesManager />);
    expect(screen.getByText('PLC Resources')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /add resource/i })
    ).toBeInTheDocument();
  });

  it('shows the create form after clicking Add Resource', () => {
    render(<PlcResourcesManager />);
    fireEvent.click(screen.getByRole('button', { name: /add resource/i }));
    expect(
      screen.getByRole('form', { name: /create resource/i })
    ).toBeInTheDocument();
  });

  it('calls createResource with the assembled payload on submit', async () => {
    render(<PlcResourcesManager />);
    fireEvent.click(screen.getByRole('button', { name: /add resource/i }));

    fireEvent.change(screen.getByPlaceholderText(/unit 3 planning doc/i), {
      target: { value: 'Spring PD Doc' },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/https:\/\/docs\.google\.com/i),
      {
        target: { value: 'https://docs.google.com/d/spring' },
      }
    );

    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(mockCreateResource).toHaveBeenCalledTimes(1);
    });

    const payload = mockCreateResource.mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      kind: 'doc',
      title: 'Spring PD Doc',
      refId: 'https://docs.google.com/d/spring',
      scope: 'all',
      plcIds: [],
    });
  });

  it('shows an error when title is empty on submit', async () => {
    render(<PlcResourcesManager />);
    fireEvent.click(screen.getByRole('button', { name: /add resource/i }));

    fireEvent.change(
      screen.getByPlaceholderText(/https:\/\/docs\.google\.com/i),
      {
        target: { value: 'https://docs.google.com/d/x' },
      }
    );
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/title is required/i);
    });
    expect(mockCreateResource).not.toHaveBeenCalled();
  });

  it('shows an error when scope is "selected" but no PLCs are chosen', async () => {
    render(<PlcResourcesManager />);
    fireEvent.click(screen.getByRole('button', { name: /add resource/i }));

    fireEvent.change(screen.getByPlaceholderText(/unit 3 planning doc/i), {
      target: { value: 'My Doc' },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/https:\/\/docs\.google\.com/i),
      {
        target: { value: 'https://docs.google.com/d/x' },
      }
    );
    fireEvent.click(screen.getByRole('radio', { name: /selected plcs/i }));
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /select at least one plc/i
      );
    });
    expect(mockCreateResource).not.toHaveBeenCalled();
  });

  it('calls createResource with correct plcIds when scope is "selected"', async () => {
    render(<PlcResourcesManager />);
    fireEvent.click(screen.getByRole('button', { name: /add resource/i }));

    fireEvent.change(screen.getByPlaceholderText(/unit 3 planning doc/i), {
      target: { value: 'Targeted Doc' },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/https:\/\/docs\.google\.com/i),
      {
        target: { value: 'https://docs.google.com/d/targeted' },
      }
    );

    fireEvent.click(screen.getByRole('radio', { name: /selected plcs/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /ela plc/i }));

    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(mockCreateResource).toHaveBeenCalledTimes(1);
    });

    const payload = mockCreateResource.mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      scope: 'selected',
      plcIds: ['plc-a'],
    });
  });

  it('hides the form after a successful submit', async () => {
    render(<PlcResourcesManager />);
    fireEvent.click(screen.getByRole('button', { name: /add resource/i }));

    fireEvent.change(screen.getByPlaceholderText(/unit 3 planning doc/i), {
      target: { value: 'Done Doc' },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/https:\/\/docs\.google\.com/i),
      {
        target: { value: 'https://docs.google.com/d/done' },
      }
    );
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(
        screen.queryByRole('form', { name: /create resource/i })
      ).not.toBeInTheDocument();
    });
  });

  it('toasts an error when deleting a resource fails (no silent failure)', async () => {
    vi.mocked(usePlcResources).mockReturnValue({
      resources: [
        {
          id: 'res-1',
          kind: 'doc',
          title: 'Planning Doc',
          description: '',
          refId: 'https://docs.google.com/d/x',
          scope: 'all',
          plcIds: [],
          createdByAdminUid: 'admin-1',
          createdByAdminEmail: 'admin@school.edu',
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      loading: false,
      error: null,
      createResource: mockCreateResource,
      updateResource: mockUpdateResource,
      deleteResource: mockDeleteResource,
    });
    mockDeleteResource.mockRejectedValueOnce(new Error('Permission denied'));
    const confirmSpy = mockShowConfirm.mockResolvedValue(true);

    try {
      render(<PlcResourcesManager />);
      fireEvent.click(
        screen.getByRole('button', { name: /delete planning doc/i })
      );

      await waitFor(() => {
        expect(mockAddToast).toHaveBeenCalledTimes(1);
      });
      expect(mockAddToast.mock.calls[0][1]).toBe('error');
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it('renders a resource row kind badge translated via t(), not the raw KIND_LABELS constant', () => {
    vi.mocked(usePlcResources).mockReturnValue({
      resources: [
        {
          id: 'res-1',
          kind: 'doc',
          title: 'Planning Doc',
          description: '',
          refId: 'https://docs.google.com/d/x',
          scope: 'all',
          plcIds: [],
          createdByAdminUid: 'admin-1',
          createdByAdminEmail: 'admin@school.edu',
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      loading: false,
      error: null,
      createResource: mockCreateResource,
      updateResource: mockUpdateResource,
      deleteResource: mockDeleteResource,
    });

    render(<PlcResourcesManager />);

    expect(screen.getByText('[Document / Link]')).toBeInTheDocument();
  });
});

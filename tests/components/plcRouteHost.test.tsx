import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { PlcRouteHost } from '@/components/plc/PlcRouteHost';
import type { Plc } from '@/types';
import type { PlcSectionId } from '@/components/plc/sections';
import type { ParsedPlcPath } from '@/utils/plcPath';

const layout = vi.hoisted(() => ({ framed: false }));
vi.mock('@/hooks/usePageFrame', () => ({
  usePageFrame: () => layout.framed,
}));

const mockSpaNavigate = vi.fn<(path: string) => void>();
vi.mock('@/utils/plcPath', async () => {
  const actual =
    await vi.importActual<typeof import('@/utils/plcPath')>('@/utils/plcPath');
  return {
    ...actual,
    spaNavigate: (path: string) => mockSpaNavigate(path),
  };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }): string =>
      o?.defaultValue ?? _k,
  }),
}));

interface MockPlcsResult {
  plcs: Plc[];
  loading: boolean;
}
const mockUsePlcs = vi.fn<() => MockPlcsResult>();
vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => mockUsePlcs(),
}));

interface MockAuth {
  user: { uid: string; displayName: string; email: string } | null;
}
const mockUseAuth = vi.fn<() => MockAuth>();
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => false, ...mockUseAuth() }),
}));

interface ProviderProps {
  plcId: string;
  plc: Plc | null;
  activeSection: PlcSectionId;
  children: React.ReactNode;
}
const providerProps = vi.fn<(p: Omit<ProviderProps, 'children'>) => void>();
vi.mock('@/context/PlcContext', () => ({
  PlcProvider: ({ plcId, plc, activeSection, children }: ProviderProps) => {
    providerProps({ plcId, plc, activeSection });
    return (
      <div
        data-testid="plc-provider"
        data-plc-id={plcId}
        data-resolved-id={plc?.id ?? ''}
        data-active-section={activeSection}
      >
        {children}
      </div>
    );
  },
}));

vi.mock('@/components/plc/PlcDashboard', () => ({
  PlcDashboard: ({
    plc,
    activeSection,
    onClose,
  }: {
    plc: Plc;
    activeSection: PlcSectionId;
    onClose: () => void;
  }) => (
    <div
      data-testid="plc-dashboard"
      data-plc-id={plc.id}
      data-active-section={activeSection}
    >
      <span data-testid={`section-${activeSection}`}>{activeSection} body</span>
      <button type="button" onClick={onClose}>
        close-dashboard
      </button>
    </div>
  ),
}));

vi.mock('@/components/plc/PlcIndexHub', () => ({
  PlcIndexHub: ({
    plcs,
    loading,
    userUid,
    userEmail,
    onClose,
  }: {
    plcs: Plc[];
    loading: boolean;
    userUid: string | null;
    userEmail: string | null;
    onClose: () => void;
  }) => (
    <div
      data-testid="plc-index-hub"
      data-count={plcs.length}
      data-loading={String(loading)}
      data-uid={userUid ?? ''}
      data-email={userEmail ?? ''}
    >
      <button type="button" onClick={onClose}>
        close-hub
      </button>
    </div>
  ),
}));

const fakePlc: Plc = {
  id: 'plc-42',
  name: 'Grade 6 Science',
  leadUid: 'uid-a',
  members: {},
  memberUids: ['uid-a', 'uid-b'],
  memberEmails: {
    'uid-a': 'alice@school.edu',
    'uid-b': 'bob@school.edu',
  },
  createdAt: 1000,
  updatedAt: 2000,
};

function parsed(over: Partial<ParsedPlcPath> = {}): ParsedPlcPath {
  return {
    plcId: 'plc-42',
    section: 'home',
    meetingId: null,
    assessmentId: null,
    docId: null,
    ...over,
  };
}

function setUser(uid: string | null) {
  mockUseAuth.mockReturnValue({
    user: uid ? { uid, displayName: 'Alice', email: 'alice@school.edu' } : null,
  });
}

describe('PlcRouteHost (Wave 1 — deep-link resolution + provider/routing wiring)', () => {
  beforeEach(() => {
    mockUsePlcs.mockReset();
    mockUseAuth.mockReset();
    mockSpaNavigate.mockReset();
    providerProps.mockReset();
    setUser('uid-a');
    mockUsePlcs.mockReturnValue({ plcs: [fakePlc], loading: false });
  });

  it('renders the deep-linked section through PlcProvider + PlcDashboard', () => {
    render(<PlcRouteHost parsed={parsed({ section: 'settings' })} />);

    expect(screen.getByTestId('section-settings')).toBeInTheDocument();
    expect(screen.getByTestId('plc-dashboard')).toHaveAttribute(
      'data-active-section',
      'settings'
    );
    expect(screen.queryByTestId('plc-index-hub')).not.toBeInTheDocument();
  });

  it('mounts PlcProvider with the resolved live Plc and the parsed section', () => {
    render(<PlcRouteHost parsed={parsed({ section: 'docs' })} />);

    expect(providerProps).toHaveBeenCalledWith({
      plcId: 'plc-42',
      plc: fakePlc,
      activeSection: 'docs',
    });

    const provider = screen.getByTestId('plc-provider');
    expect(provider).toHaveAttribute('data-plc-id', 'plc-42');
    expect(provider).toHaveAttribute('data-resolved-id', 'plc-42');
    expect(provider).toHaveAttribute('data-active-section', 'docs');

    expect(screen.getByTestId('plc-dashboard')).toHaveAttribute(
      'data-plc-id',
      'plc-42'
    );
  });

  it('renders the home section for a bare /plc/:id deep link', () => {
    render(<PlcRouteHost parsed={parsed({ section: 'home' })} />);

    expect(screen.getByTestId('plc-provider')).toHaveAttribute(
      'data-active-section',
      'home'
    );
    expect(screen.getByTestId('section-home')).toBeInTheDocument();
  });

  it('renders the index hub for the bare /plc route (no plcId)', () => {
    render(<PlcRouteHost parsed={parsed({ plcId: null })} />);

    const hub = screen.getByTestId('plc-index-hub');
    expect(hub).toBeInTheDocument();
    expect(hub).toHaveAttribute('data-uid', 'uid-a');
    expect(hub).toHaveAttribute('data-email', 'alice@school.edu');
    expect(hub).toHaveAttribute('data-count', '1');
    expect(screen.queryByTestId('plc-dashboard')).not.toBeInTheDocument();
    expect(screen.queryByTestId('plc-provider')).not.toBeInTheDocument();
  });

  it('renders the loading state while the PLC list is loading and unresolved', () => {
    mockUsePlcs.mockReturnValue({ plcs: [], loading: true });

    render(<PlcRouteHost parsed={parsed({ section: 'settings' })} />);

    expect(screen.getByLabelText('Loading team…')).toBeInTheDocument();
    expect(screen.queryByTestId('plc-dashboard')).not.toBeInTheDocument();
  });

  it('renders the not-found card for a resolved-but-missing PLC (stale deep link)', () => {
    mockUsePlcs.mockReturnValue({ plcs: [], loading: false });

    render(<PlcRouteHost parsed={parsed({ plcId: 'gone' })} />);

    expect(screen.getByText('Team not found')).toBeInTheDocument();
    expect(screen.queryByTestId('plc-dashboard')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Back to my board'));
    expect(mockSpaNavigate).toHaveBeenCalledWith('/');
  });
});

describe('PlcRouteHost in the page frame', () => {
  beforeEach(() => {
    layout.framed = true;
    mockSpaNavigate.mockReset();
    setUser('uid-a');
    return () => {
      layout.framed = false;
    };
  });

  it('shows placeholder rows and a way back while teams load', () => {
    mockUsePlcs.mockReturnValue({ plcs: [], loading: true });
    render(<PlcRouteHost parsed={parsed()} />);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }));
    expect(mockSpaNavigate).toHaveBeenCalledWith('/');
  });

  it('says when the team is not found', () => {
    mockUsePlcs.mockReturnValue({ plcs: [], loading: false });
    render(<PlcRouteHost parsed={parsed()} />);
    expect(
      screen.getByRole('heading', { name: 'Team not found', level: 2 })
    ).toBeInTheDocument();
  });
});

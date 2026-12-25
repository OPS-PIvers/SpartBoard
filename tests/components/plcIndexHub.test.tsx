import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { PlcIndexHub } from '@/components/plc/PlcIndexHub';
import type { Plc } from '@/types';
import type { PlcDirectoryEntry } from '@/hooks/usePlcBuildingDirectory';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (
      _k: string,
      o?: {
        defaultValue?: string;
        defaultValue_other?: string;
        count?: number;
        email?: string;
      }
    ): string => {
      if (!o) return _k;
      const count = o.count;
      let template = o.defaultValue ?? _k;
      if (count !== undefined && count !== 1 && o.defaultValue_other) {
        template = o.defaultValue_other;
      }
      if (count !== undefined) {
        template = template.replace(/\{\{count\}\}/g, String(count));
      }
      if (o.email !== undefined) {
        template = template.replace(/\{\{email\}\}/g, o.email);
      }
      return template;
    },
  }),
}));

const flag = vi.hoisted(() => ({ framed: false }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessFeature: (id: string) => id === 'page-frame' && flag.framed,
  }),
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

vi.mock('@/hooks/usePlcBuildingDirectory', () => ({
  usePlcBuildingDirectory: vi.fn(),
}));
import { usePlcBuildingDirectory } from '@/hooks/usePlcBuildingDirectory';

const dirMock = vi.mocked(usePlcBuildingDirectory);

const setDirectory = (override: {
  entries?: PlcDirectoryEntry[];
  loading?: boolean;
  error?: Error | null;
  orgId?: string | null;
  buildingId?: string | null;
}) => {
  dirMock.mockReturnValue({
    entries: override.entries ?? [],
    loading: override.loading ?? false,
    error: override.error ?? null,
    orgId: 'orgId' in override ? (override.orgId ?? null) : 'org-1',
    buildingId:
      'buildingId' in override ? (override.buildingId ?? null) : 'bldg-1',
  });
};

const USER_UID = 'me-uid';
const USER_EMAIL = 'me@example.com';

const makePlc = (over: Partial<Plc> & { id: string; name: string }): Plc => ({
  leadUid: USER_UID,
  members: {},
  memberUids: [USER_UID],
  memberEmails: {},
  orgId: 'org-1',
  buildingId: 'bldg-1',
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

const renderHub = (over?: { plcs?: Plc[]; loading?: boolean }) =>
  render(
    <PlcIndexHub
      plcs={over?.plcs ?? []}
      loading={over?.loading ?? false}
      userUid={USER_UID}
      userEmail={USER_EMAIL}
      onClose={() => undefined}
    />
  );

beforeEach(() => {
  vi.clearAllMocks();
  flag.framed = false;
  setDirectory({});
});

describe('PlcIndexHub — Your PLCs section', () => {
  it('lists the user PLCs and badges the one they lead', () => {
    renderHub({
      plcs: [
        makePlc({
          id: 'p1',
          name: 'Led Team',
          leadUid: USER_UID,
          memberUids: [USER_UID, 'x'],
        }),
        makePlc({
          id: 'p2',
          name: 'Member Team',
          leadUid: 'someone-else',
          memberUids: [USER_UID, 'a', 'b'],
        }),
      ],
    });

    expect(screen.getByText('Led Team')).toBeInTheDocument();
    expect(screen.getByText('Member Team')).toBeInTheDocument();
    expect(screen.getAllByText('Lead')).toHaveLength(1);
    expect(screen.getByText(/2 Members/)).toBeInTheDocument();
    expect(screen.getByText(/3 Members/)).toBeInTheDocument();
  });

  it('navigates to /plc/:id when a PLC is clicked', () => {
    renderHub({ plcs: [makePlc({ id: 'p1', name: 'Click Me' })] });

    fireEvent.click(screen.getByText('Click Me'));
    expect(mockSpaNavigate).toHaveBeenCalledWith('/plc/p1');
  });

  it('shows the empty state when the user has no PLCs', () => {
    renderHub({ plcs: [] });
    expect(screen.getByText('No teams yet')).toBeInTheDocument();
  });
});

describe('PlcIndexHub — team types', () => {
  it('titles the hub My Teams and labels each row with its type', () => {
    renderHub({
      plcs: [
        makePlc({ id: 'p1', name: 'Mentors', groupType: 'mentoring' }),
        makePlc({ id: 'p2', name: 'Grade 4' }),
      ],
    });
    expect(screen.getByText('My Teams')).toBeInTheDocument();
    expect(screen.getByText(/Mentoring ·/)).toBeInTheDocument();
    expect(screen.getByText(/PLC ·/)).toBeInTheDocument();
  });
});

describe('PlcIndexHub — PLCs in my building directory', () => {
  it('lists discoverable PLCs with member counts and a join hint', () => {
    setDirectory({
      entries: [
        {
          id: 'd1',
          name: 'Neighbor Science',
          memberCount: 4,
          orgId: 'org-1',
          buildingId: 'bldg-1',
        },
      ],
    });

    renderHub({ plcs: [] });

    expect(screen.getByText('Teams in my building')).toBeInTheDocument();
    expect(screen.getByText('Neighbor Science')).toBeInTheDocument();
    expect(screen.getByText('4 members')).toBeInTheDocument();
    expect(
      screen.getByTitle(`Ask a member to invite ${USER_EMAIL}.`)
    ).toHaveTextContent('Ask to join');
  });

  it('shows the directory empty notice when there are no discoverable PLCs', () => {
    setDirectory({ entries: [] });
    renderHub({ plcs: [makePlc({ id: 'p1', name: 'Mine' })] });

    expect(screen.getByText('No other teams to show')).toBeInTheDocument();
  });

  it('shows the "directory unavailable" notice when the user has no org', () => {
    setDirectory({ entries: [], orgId: null, buildingId: null });
    renderHub({ plcs: [] });

    expect(
      screen.getByText('Building directory unavailable')
    ).toBeInTheDocument();
    expect(screen.queryByText('Ask to join')).not.toBeInTheDocument();
  });

  it('does not render the join hint when the user has no email', () => {
    setDirectory({
      entries: [
        {
          id: 'd1',
          name: 'Neighbor',
          memberCount: 2,
          orgId: 'org-1',
          buildingId: 'bldg-1',
        },
      ],
    });

    render(
      <PlcIndexHub
        plcs={[]}
        loading={false}
        userUid={USER_UID}
        userEmail={null}
        onClose={() => undefined}
      />
    );

    expect(screen.getByText('Ask to join')).not.toHaveAttribute('title');
  });
});

describe('PlcIndexHub in the page frame', () => {
  beforeEach(() => {
    flag.framed = true;
  });

  const neighbor: PlcDirectoryEntry = {
    id: 'd1',
    name: 'Neighbor Science',
    memberCount: 4,
    orgId: 'org-1',
    buildingId: 'bldg-1',
  };

  it('opens a team from its row and shows its details as plain text', () => {
    renderHub({
      plcs: [
        makePlc({ id: 'p1', name: 'Led Team', memberUids: [USER_UID, 'x'] }),
        makePlc({ id: 'p2', name: 'Other', leadUid: 'x' }),
      ],
    });
    expect(
      screen.getByRole('dialog', { name: 'My Teams' })
    ).toBeInTheDocument();
    expect(screen.getByText('PLC · 2 members · Lead')).toBeInTheDocument();
    expect(screen.getByText('PLC · 1 member')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Led Team'));
    expect(mockSpaNavigate).toHaveBeenCalledWith('/plc/p1');
  });

  it('says once how to join a team in the building', () => {
    setDirectory({ entries: [neighbor, { ...neighbor, id: 'd2' }] });
    renderHub();
    expect(
      screen.getAllByText(`Ask a member to invite ${USER_EMAIL}.`)
    ).toHaveLength(1);
    expect(screen.queryByText('Ask to join')).not.toBeInTheDocument();
  });

  it('waits for your teams before showing the building list', () => {
    setDirectory({ entries: [neighbor] });
    renderHub({ loading: true });
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('Teams in my building')).not.toBeInTheDocument();
  });

  it('shows the empty and no-school messages', () => {
    setDirectory({ orgId: null });
    renderHub();
    expect(screen.getByText('No teams yet')).toBeInTheDocument();
    expect(
      screen.getByText('Your account has no school yet.')
    ).toBeInTheDocument();
  });
});

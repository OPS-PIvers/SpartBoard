import React from 'react';
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type Mock,
} from 'vitest';
import {
  render,
  screen,
  fireEvent,
  act,
  cleanup,
} from '@testing-library/react';

vi.mock('lucide-react', () => {
  function icon(name: string) {
    const Stub = (props: React.HTMLAttributes<HTMLSpanElement>) =>
      React.createElement('span', { 'data-icon': name, ...props });
    Stub.displayName = name;
    return Stub;
  }
  return new Proxy(
    {},
    {
      get(target: Record<string, unknown>, prop) {
        if (prop === '__esModule') return true;
        if (prop === 'then') return undefined;
        if (typeof prop === 'string' && !(prop in target)) {
          target[prop] = icon(prop);
        }
        return target[prop as string];
      },
    }
  );
});

const authState: { roleId: string | null; buildingIds: string[] } = {
  roleId: null,
  buildingIds: [],
};
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'admin-1' }, ...authState }),
}));

vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [
    { id: 'high', name: 'High School', gradeLevels: [], gradeLabel: '9-12' },
    { id: 'middle', name: 'Middle School', gradeLevels: [], gradeLabel: '6-8' },
  ],
}));

vi.mock('@/config/firebase', () => ({ db: { __mock: 'db' } }));

interface Listener {
  next: (snap: unknown) => void;
  error: (err: unknown) => void;
}
let listeners: Listener[];

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, ...segs: string[]) => segs.join('/')),
  onSnapshot: vi.fn(
    (
      _ref: unknown,
      next: (snap: unknown) => void,
      error: (err: unknown) => void
    ) => {
      listeners.push({ next, error });
      return vi.fn();
    }
  ),
  setDoc: vi.fn().mockResolvedValue(undefined),
}));

import { setDoc } from 'firebase/firestore';
import { PresetSubEmailsManager } from '@/components/admin/PresetSubEmailsManager';

const setDocMock = setDoc as unknown as Mock;

const fakeDocSnap = (data: Record<string, unknown> | undefined) => ({
  data: () => data,
});

describe('PresetSubEmailsManager — email case handling', () => {
  beforeEach(() => {
    listeners = [];
    setDocMock.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
  });

  it('stores a newly-added preset email lowercased, matching the rest of the app', () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(fakeDocSnap({ emails: [] }));
    });

    const input = screen.getByPlaceholderText('ohssub@orono.k12.mn.us');
    fireEvent.change(input, { target: { value: 'Sub@Orono.K12.MN.US' } });
    fireEvent.click(screen.getByRole('button', { name: /add/i }));

    expect(screen.getByText('sub@orono.k12.mn.us')).toBeInTheDocument();
    expect(screen.queryByText('Sub@Orono.K12.MN.US')).not.toBeInTheDocument();
  });

  it('de-dupes an existing preset email against a differently-cased new entry', () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({ emails: ['sub@orono.k12.mn.us'] })
      );
    });

    const input = screen.getByPlaceholderText('ohssub@orono.k12.mn.us');
    fireEvent.change(input, { target: { value: 'SUB@ORONO.K12.MN.US' } });
    fireEvent.click(screen.getByRole('button', { name: /add/i }));

    expect(screen.getAllByText(/sub@orono\.k12\.mn\.us/i)).toHaveLength(1);
  });

  it('normalizes a legacy mixed-case Firestore entry when seeding the draft list', () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({ emails: ['Sub@Orono.K12.MN.US'] })
      );
    });

    expect(screen.getByText('sub@orono.k12.mn.us')).toBeInTheDocument();
    expect(screen.queryByText('Sub@Orono.K12.MN.US')).not.toBeInTheDocument();
  });

  it('dedups case-variant legacy entries when seeding the draft list', () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({
          emails: ['Sub@Orono.K12.MN.US', 'sub@orono.k12.mn.us'],
        })
      );
    });

    expect(screen.getAllByText('sub@orono.k12.mn.us')).toHaveLength(1);
  });

  it('does not duplicate an entry when Add is clicked twice before a re-render (double-click)', () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(fakeDocSnap({ emails: [] }));
    });

    const input = screen.getByPlaceholderText('ohssub@orono.k12.mn.us');
    fireEvent.change(input, { target: { value: 'sub@orono.k12.mn.us' } });
    const addButton = screen.getByRole('button', { name: /add/i });
    act(() => {
      fireEvent.click(addButton);
      fireEvent.click(addButton);
    });

    expect(screen.getAllByText('sub@orono.k12.mn.us')).toHaveLength(1);
  });

  it('drops whitespace-only entries when seeding the draft list', () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({ emails: ['   ', 'valid@orono.k12.mn.us'] })
      );
    });

    expect(screen.getByText('1 preset email')).toBeInTheDocument();
    expect(screen.getByText('valid@orono.k12.mn.us')).toBeInTheDocument();
  });

  it('does not clear a save-failure error when a duplicate email is submitted', async () => {
    setDocMock.mockRejectedValueOnce(new Error('permission-denied'));
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({ emails: ['Sub@Orono.K12.MN.US'] })
      );
    });

    const input = screen.getByPlaceholderText('ohssub@orono.k12.mn.us');
    fireEvent.change(input, { target: { value: 'sub@orono.k12.mn.us' } });

    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(
      await screen.findByText(
        'Failed to save. Check Firestore rules and try again.'
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add/i }));

    expect(
      screen.getByText('Failed to save. Check Firestore rules and try again.')
    ).toBeInTheDocument();
  });

  it('marks dirty (Save enabled) when legacy Firestore data required normalization', () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({ emails: ['Sub@Orono.K12.MN.US', 'sub@orono.k12.mn.us'] })
      );
    });

    expect(screen.getByRole('button', { name: /save/i })).toBeEnabled();
  });

  it('leaves Save disabled when Firestore data is already clean', () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({ emails: ['sub@orono.k12.mn.us'] })
      );
    });

    expect(screen.getByRole('button', { name: /save/i })).toBeDisabled();
  });

  it('shows "Unsaved changes" (not a stale "Saved" label) after editing again post-save', async () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(fakeDocSnap({ emails: [] }));
    });

    const input = screen.getByPlaceholderText('ohssub@orono.k12.mn.us');
    fireEvent.change(input, { target: { value: 'first@orono.k12.mn.us' } });
    fireEvent.click(screen.getByRole('button', { name: /add/i }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /save/i }));
      await Promise.resolve();
    });

    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({ emails: ['first@orono.k12.mn.us'] })
      );
    });
    expect(screen.getByText(/^Saved /)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'second@orono.k12.mn.us' } });
    fireEvent.click(screen.getByRole('button', { name: /add/i }));

    expect(screen.getByRole('button', { name: /save/i })).toBeEnabled();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(screen.queryByText(/^Saved /)).not.toBeInTheDocument();
  });
});

describe('PresetSubEmailsManager — building scope', () => {
  beforeEach(() => {
    listeners = [];
  });
  afterEach(() => {
    authState.roleId = null;
    authState.buildingIds = [];
    cleanup();
  });

  it('offers a site admin every building', () => {
    render(<PresetSubEmailsManager />);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'High School',
      'Middle School',
    ]);
  });

  it('offers a building admin only their own buildings, legacy ids included', () => {
    authState.roleId = 'building_admin';
    authState.buildingIds = ['orono-middle-school'];
    render(<PresetSubEmailsManager />);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Middle School',
    ]);
  });

  it('shows an empty state to a building admin with no buildings', () => {
    authState.roleId = 'building_admin';
    render(<PresetSubEmailsManager />);
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No buildings to manage.')).toBeInTheDocument();
    expect(listeners).toHaveLength(0);
  });
});

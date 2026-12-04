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

// Regression guard, same bug class as BetaUsersPanel.test.tsx ("stores beta
// user emails lowercased, matching the rest of the app"): every other
// admin-side "add an email" call site (BetaUsersPanel, GlobalPermissionsManager,
// BackgroundManager) lowercases the trimmed input before storing/deduping it,
// because Firestore array membership and downstream `.includes()` checks are
// case-sensitive. PresetSubEmailsManager (`/preset_sub_emails/{buildingId}`,
// consumed by ShareLinkCreatorModal's sub-email chip picker) was never
// updated to match — `addEmail()` stores whatever case the admin typed and
// de-dupes via a case-sensitive `draftEmails.includes(trimmed)`, so adding
// "Sub@orono.k12.mn.us" and later "sub@orono.k12.mn.us" produces two
// preset chips for the same real mailbox instead of one.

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

    // Only one chip for the mailbox, not two case-variant duplicates.
    expect(screen.getAllByText(/sub@orono\.k12\.mn\.us/i)).toHaveLength(1);
  });

  // Regression (#2432 review): a legacy mixed-case Firestore entry used to
  // seed draftEmails as-is (raw, un-normalized). The admin would see the
  // stale casing in the list, and typing the lowercase replacement got
  // silently blocked by addEmail's case-insensitive dedup check — correct
  // dedup, but no visible cue why. Normalizing at snapshot time means the
  // draft always displays (and dedups against) the same canonical value
  // usePresetSubEmails hands to every other consumer.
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

  // Regression (#2432 review): addEmail's dedup check read the outer
  // `draftEmails` closure, then called setDraftEmails with an unconditional
  // append — two separate operations, not one atomic update. Two Add clicks
  // dispatched before React re-renders (e.g. a double-click) both read the
  // same stale `draftEmails` snapshot, both pass the dedup check, and both
  // enqueue an append — yielding a duplicate entry. Fixed by moving the
  // dedup check inside the setDraftEmails functional updater (matches the
  // already-atomic pattern in ShareLinkCreatorModal/
  // ShareCollectionLinkCreatorModal).
  it('does not duplicate an entry when Add is clicked twice before a re-render (double-click)', () => {
    render(<PresetSubEmailsManager />);

    act(() => {
      listeners[listeners.length - 1].next(fakeDocSnap({ emails: [] }));
    });

    const input = screen.getByPlaceholderText('ohssub@orono.k12.mn.us');
    fireEvent.change(input, { target: { value: 'sub@orono.k12.mn.us' } });
    const addButton = screen.getByRole('button', { name: /add/i });
    // Both clicks inside one act() batch React's updates together, so the
    // second addEmail() call reads the same pre-click `draftEmails` state
    // as the first — reproducing the race a real double-click can hit.
    act(() => {
      fireEvent.click(addButton);
      fireEvent.click(addButton);
    });

    expect(screen.getAllByText('sub@orono.k12.mn.us')).toHaveLength(1);
  });

  // Regression (#2432 round-8 review): a whitespace-only Firestore entry
  // ('   ') trims to '', which passed the old dedup filter — the admin
  // draft list showed an invisible, permanently-enabled, inert chip.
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

  // Regression (#2432 round-9 review): moving the dedup check into the
  // functional updater dropped the early return that used to keep
  // setError(null) off the duplicate path — it now fires unconditionally.
  // A live save-failure error message got silently wiped by a subsequent
  // duplicate Add, with no indication to the admin that the save is still
  // failing.
  it('does not clear a save-failure error when a duplicate email is submitted', async () => {
    setDocMock.mockRejectedValueOnce(new Error('permission-denied'));
    render(<PresetSubEmailsManager />);

    // Legacy mixed-case raw data (see the "marks dirty..." test below) makes
    // Save enabled immediately, with no add-cycle needed first.
    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({ emails: ['Sub@Orono.K12.MN.US'] })
      );
    });

    // Type a value that's already a duplicate of the (normalized) existing
    // entry BEFORE the save fails — this fireEvent.change's onChange handler
    // clears error too (correct, pre-existing, unrelated behavior), but no
    // error exists yet at this point, so it's a no-op here. Doing this
    // *after* the save failure instead would let that unrelated onChange
    // path silently clear the error, masking whether THIS fix (in
    // addEmail's own duplicate branch) actually works.
    const input = screen.getByPlaceholderText('ohssub@orono.k12.mn.us');
    fireEvent.change(input, { target: { value: 'sub@orono.k12.mn.us' } });

    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(
      await screen.findByText(
        'Failed to save. Check Firestore rules and try again.'
      )
    ).toBeInTheDocument();

    // Click Add with no further onChange — exercises addEmail's own
    // duplicate path in isolation.
    fireEvent.click(screen.getByRole('button', { name: /add/i }));

    expect(
      screen.getByText('Failed to save. Check Firestore rules and try again.')
    ).toBeInTheDocument();
  });

  // Regression (#2432 round-9 review): snapshot.emails is already
  // normalized/deduped, and draftEmails seeds from it — comparing the two
  // for `dirty` always matches right after seeding, permanently disabling
  // Save for a building whose legacy Firestore data (case variants,
  // whitespace, duplicates) needs the cleaned-up result written back.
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

  // Regression: the footer status text checked `savedAt` before `dirty`, so
  // once a save ever succeeded, the stale "Saved HH:MM:SS" label stuck
  // around forever — even after a later edit made the Save button enabled
  // again. An admin editing a second time after an earlier save had no
  // visible cue their new changes were unsaved.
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

    // Firestore echoes the successful write back through onSnapshot.
    act(() => {
      listeners[listeners.length - 1].next(
        fakeDocSnap({ emails: ['first@orono.k12.mn.us'] })
      );
    });
    expect(screen.getByText(/^Saved /)).toBeInTheDocument();

    // A second edit after the save should mark the panel dirty again.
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

import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const setDocMock = vi.fn(
  (_ref: { path: string }, _data: unknown, _opts?: unknown) => Promise.resolve()
);
const snapshotData: Record<string, Record<string, unknown> | undefined> = {
  quiz_recording_notice: { enabled: true },
  paper_answer_sheets: undefined,
  student_grammarly: undefined,
  roster_groups_integration: undefined,
  quiz_document_import: undefined,
  sub_launch_as_teacher: undefined,
  verified_classes_fill: undefined,
  focus_sessions: undefined,
  graduated_switches: undefined,
};

vi.mock('@/hooks/useImportConversionSettings', async () => {
  const { normalizeImportConversionSettings } =
    await import('@/config/importConversion');
  return {
    useImportConversionSettings: () => normalizeImportConversionSettings({}),
  };
});
vi.mock('@/config/firebase', () => ({
  db: {},
  functions: {},
  isAuthBypass: false,
}));
vi.mock('firebase/functions', () => ({
  httpsCallable: () => () => Promise.resolve({ data: { counts: {} } }),
}));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, collection: string, id: string) => ({
    path: `${collection}/${id}`,
    id,
  }),
  onSnapshot: (
    ref: { id: string },
    next: (snap: { data: () => unknown }) => void
  ) => {
    next({ data: () => snapshotData[ref.id] });
    return () => undefined;
  },
  setDoc: (ref: { path: string }, data: unknown, opts?: unknown) =>
    setDocMock(ref, data, opts),
  arrayUnion: (...items: unknown[]) => ({ arrayUnion: items }),
  runTransaction: (
    _db: unknown,
    fn: (tx: {
      get: () => Promise<{ exists: () => boolean; data: () => unknown }>;
      set: (ref: { path: string }, data: unknown) => void;
    }) => Promise<unknown>
  ) =>
    fn({
      get: () => Promise.resolve({ exists: () => true, data: () => liveDoc }),
      set: (ref, data) => void setDocMock(ref, data),
    }),
  collection: vi.fn(),
  addDoc: vi.fn(),
  serverTimestamp: vi.fn(),
  getDocs: () =>
    Promise.resolve({
      forEach: (cb: (d: { data: () => unknown }) => void) =>
        savedPermissions.forEach((p) => cb({ data: () => p })),
    }),
}));

const { authState } = vi.hoisted(() => ({
  authState: { roleId: 'super_admin' },
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { email: 'admin@test.com' },
    roleId: authState.roleId,
    orgId: 'orono',
  }),
}));

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));

let savedPermissions: Record<string, unknown>[] = [];
let liveDoc: Record<string, unknown> = {};

import { PreviewsPanel } from './PreviewsPanel';
import { AccessSearchContext } from './accessSearchContext';

const renderPanel = async () => {
  render(<PreviewsPanel />);
  await screen.findByRole(
    'switch',
    { name: 'Turn off Grammarly for students district switch' },
    { timeout: 5000 }
  );
};

const expandRow = (id: string, label: string) => {
  fireEvent.click(
    within(screen.getByTestId(`access-row-${id}`)).getAllByRole('button', {
      name: new RegExp(label),
    })[0]
  );
};

const openMenu = (key: string) =>
  fireEvent.click(screen.getByTestId(`wrap-up-${key}`));

const district = (title: string) =>
  screen.getByRole('switch', { name: `${title} district switch` });

describe('PreviewsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    savedPermissions = [];
  });

  it('pairs a district switch with its access flag on one row', async () => {
    await renderPanel();
    const row = screen.getByTestId('access-row-paper-answer-sheets');
    expect(row).toContainElement(district('Paper response sheets'));
    expect(row).toHaveTextContent('Off everywhere');
  });

  it('shows the Import add-ons on the Import anything lists, with no separate Options list', async () => {
    await renderPanel();
    expect(screen.queryByTestId('access-row-import-flashcards')).toBeNull();
    expandRow('universal-import', 'Import anything');
    expect(screen.queryByTestId('preview-group-universal-import')).toBeNull();
    const offers = screen.getByTestId('import-offers');
    expect(
      within(offers).getByRole('radiogroup', {
        name: 'Import: send from the Chrome extension access',
      })
    ).toBeInTheDocument();
    expect(offers).toHaveTextContent('Send from the Chrome extension');
  });

  it('keeps a switched-off Import add-on as a full row so it can be turned back on', async () => {
    savedPermissions = [
      {
        featureId: 'import-flashcards',
        enabled: false,
        accessLevel: 'admin',
        betaUsers: [],
        buildings: [],
      },
    ];
    await renderPanel();
    expandRow('universal-import', 'Import anything');
    const group = screen.getByTestId('preview-group-universal-import');
    expect(
      within(group).getByTestId('access-row-import-flashcards')
    ).toBeInTheDocument();
    expect(within(group).queryByTestId('access-row-import-link')).toBeNull();
    // Turning it back on keeps the row until the change is saved.
    fireEvent.click(
      within(
        within(group).getByTestId('access-row-import-flashcards')
      ).getByRole('switch', { name: 'Import: Flashcards enabled' })
    );
    expect(
      within(group).getByTestId('access-row-import-flashcards')
    ).toBeInTheDocument();
  });

  it('opens the Import row when a search finds one of its add-ons', async () => {
    render(
      <AccessSearchContext.Provider
        value={{ query: 'link', setQuery: () => undefined }}
      >
        <PreviewsPanel />
      </AccessSearchContext.Provider>
    );
    const row = await screen.findByTestId('access-row-universal-import');
    expect(within(row).getByTestId('import-offers')).toBeInTheDocument();
    expect(screen.queryByTestId('access-row-import-link')).toBeNull();
    expect(
      within(row).getByRole('radiogroup', {
        name: 'Import: Link, Web link access',
      })
    ).toBeInTheDocument();
  });

  it('saves the Google Form access from its source row to its own permission doc', async () => {
    await renderPanel();
    expandRow('universal-import', 'Import anything');
    fireEvent.click(
      within(
        within(screen.getByTestId('import-source-form')).getByRole(
          'radiogroup',
          { name: 'Import: Google Forms access' }
        )
      ).getByRole('radio', { name: 'Public' })
    );
    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'global_permissions/import-google-forms'
    );
    expect(setDocMock.mock.calls[0][1]).toMatchObject({
      accessLevel: 'public',
    });
  });

  it('links a public retire-after-launch flag to a prefilled cleanup issue', async () => {
    savedPermissions = [
      {
        featureId: 'plc-docs-toolbar',
        enabled: true,
        accessLevel: 'public',
        betaUsers: [],
        buildings: [],
      },
    ];
    await renderPanel();
    openMenu('plc-docs-toolbar');
    const link = screen.getByTestId('retire-plc-docs-toolbar');
    const url = new URL(link.getAttribute('href') ?? '');
    expect(url.pathname).toBe('/OPS-PIvers/SpartBoard/issues/new');
    expect(url.searchParams.get('labels')).toBe('retire-flag');
    expect(url.searchParams.get('title')).toBe(
      'Retire flag: Google Docs toolbar in group docs'
    );
    expect(url.searchParams.get('body')).toContain(
      "canAccessFeature('plc-docs-toolbar')"
    );
    expect(screen.getByTestId('graduate-plc-docs-toolbar')).toBeEnabled();
  });

  it('graduates a public keep flag in place and moves it off the tab', async () => {
    savedPermissions = [
      {
        featureId: 'quiz-time-limit',
        enabled: true,
        accessLevel: 'public',
        betaUsers: [],
        buildings: [],
      },
    ];
    await renderPanel();
    openMenu('quiz-time-limit');
    fireEvent.click(screen.getByTestId('graduate-quiz-time-limit'));
    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'global_permissions/quiz-time-limit'
    );
    expect(setDocMock.mock.calls[0][1]).toMatchObject({
      accessLevel: 'public',
      graduated: true,
    });
    await waitFor(() =>
      expect(screen.queryByTestId('access-row-quiz-time-limit')).toBeNull()
    );
  });

  it('offers Graduate and Retire on a flag limited to some buildings', async () => {
    savedPermissions = [
      {
        featureId: 'quiz-time-limit',
        enabled: true,
        accessLevel: 'public',
        betaUsers: [],
        buildings: ['schumann'],
      },
    ];
    await renderPanel();
    openMenu('quiz-time-limit');
    expect(screen.getByTestId('graduate-quiz-time-limit')).toBeEnabled();
    const url = new URL(
      screen.getByTestId('retire-quiz-time-limit').getAttribute('href') ?? ''
    );
    const body = url.searchParams.get('body') ?? '';
    expect(body).toContain('keeps that reach in code');
    expect(body).toContain('Schumann Elementary (`schumann`)');
  });

  it('asks Claude to remove an off flag entirely', async () => {
    savedPermissions = [
      {
        featureId: 'plc-docs-toolbar',
        enabled: false,
        accessLevel: 'public',
        betaUsers: [],
        buildings: [],
      },
    ];
    await renderPanel();
    openMenu('plc-docs-toolbar');
    const url = new URL(
      screen.getByTestId('retire-plc-docs-toolbar').getAttribute('href') ?? ''
    );
    expect(url.searchParams.get('body')).toContain('is off everywhere');
  });

  it('graduates a district switch to Features and retires one by issue', async () => {
    await renderPanel();
    openMenu('student_grammarly');
    const retire = screen.getByTestId('retire-student_grammarly');
    const url = new URL(retire.getAttribute('href') ?? '');
    expect(url.searchParams.get('title')).toBe(
      'Retire district switch: Turn off Grammarly for students'
    );
    expect(url.searchParams.get('body')).toContain('is off and staying');
    fireEvent.click(screen.getByTestId('graduate-student_grammarly'));
    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'admin_settings/graduated_switches'
    );
    expect(setDocMock.mock.calls[0][1]).toEqual({
      keys: { arrayUnion: ['student_grammarly'] },
    });
  });

  it('keeps a graduated district switch off the Previews tab', async () => {
    snapshotData.graduated_switches = { keys: ['quiz_recording_notice'] };
    try {
      await renderPanel();
      expect(
        screen.queryByTestId('rollout-row-quiz_recording_notice')
      ).toBeNull();
    } finally {
      snapshotData.graduated_switches = undefined;
    }
  });

  it('holds Import anything on Previews while its options are in preview', async () => {
    savedPermissions = [
      {
        featureId: 'universal-import',
        enabled: true,
        accessLevel: 'public',
        betaUsers: [],
        buildings: [],
      },
    ];
    await renderPanel();
    expect(
      await screen.findByTestId('access-row-universal-import')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('wrap-up-universal-import')).toBeNull();
    expect(screen.queryByTestId('graduate-universal-import')).toBeNull();
    expect(screen.queryByTestId('retire-universal-import')).toBeNull();
  });

  it('keeps a graduated flag off the Previews tab', async () => {
    savedPermissions = [
      {
        featureId: 'quiz-time-limit',
        enabled: true,
        accessLevel: 'public',
        betaUsers: [],
        buildings: [],
        graduated: true,
      },
    ];
    await renderPanel();
    expect(screen.queryByTestId('access-row-quiz-time-limit')).toBeNull();
  });

  it('keeps permanent features off the Previews tab', async () => {
    await renderPanel();
    expect(screen.queryByTestId('access-row-live-session')).toBeNull();
  });

  it('shows each switch at its saved state, with a missing doc reading as off', async () => {
    await renderPanel();
    expect(district('Recording notice in quizzes')).toBeChecked();
    expect(district('Paper response sheets')).not.toBeChecked();
    expect(district('Class groups in widgets')).not.toBeChecked();
    expect(district('Turn off Grammarly for students')).not.toBeChecked();
  });

  it('writes to the roster-groups doc from its own row', async () => {
    await renderPanel();
    fireEvent.click(district('Class groups in widgets'));
    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'admin_settings/roster_groups_integration'
    );
    expect(setDocMock.mock.calls[0][1]).toEqual({ enabled: true });
  });

  it('writes to the Grammarly doc from its own row', async () => {
    await renderPanel();
    fireEvent.click(district('Turn off Grammarly for students'));
    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'admin_settings/student_grammarly'
    );
    expect(setDocMock.mock.calls[0][1]).toEqual({ enabled: true });
  });

  it('writes {enabled:true} to the right doc when a switch is turned on', async () => {
    await renderPanel();
    fireEvent.click(district('Paper response sheets'));
    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'admin_settings/paper_answer_sheets'
    );
    expect(setDocMock.mock.calls[0][1]).toEqual({ enabled: true });
  });

  // Launch-as-teacher is the one switch behind a Cloud Function that writes on
  // another user's behalf, so it has to read as off until an admin turns it on.
  it('offers substitute launching, off, and writes to its own doc', async () => {
    await renderPanel();
    const toggle = district('Substitutes can start an activity');
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);

    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'admin_settings/sub_launch_as_teacher'
    );
    expect(setDocMock.mock.calls[0][1]).toEqual({ enabled: true });
  });

  it('locks super-admin-only switches for an org admin', async () => {
    authState.roleId = 'domain_admin';
    try {
      await renderPanel();
      fireEvent.click(district('Fill verified class lists'));
      fireEvent.click(district('Substitutes can start an activity'));
      expect(setDocMock).not.toHaveBeenCalled();
    } finally {
      authState.roleId = 'super_admin';
    }
  });

  it('writes {enabled:false} when a switch is turned off', async () => {
    await renderPanel();
    fireEvent.click(district('Recording notice in quizzes'));
    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'admin_settings/quiz_recording_notice'
    );
    expect(setDocMock.mock.calls[0][1]).toEqual({ enabled: false });
  });

  it('surfaces a failed write beside the switch', async () => {
    setDocMock.mockRejectedValueOnce(
      new Error('Missing or insufficient permissions.')
    );
    await renderPanel();
    fireEvent.click(district('Paper response sheets'));
    expect(
      await screen.findByText(/insufficient permissions/)
    ).toBeInTheDocument();
  });

  it('offers the Focus live-site switch, off, and merges showLiveSite into the Focus doc', async () => {
    await renderPanel();
    const sw = district("Show each student's current site in Focus");
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'admin_settings/focus_sessions'
    );
    expect(setDocMock.mock.calls[0][1]).toEqual({ showLiveSite: true });
    expect(setDocMock.mock.calls[0][2]).toEqual({ merge: true });
  });

  it('edits Focus session hours and saves only a valid window', async () => {
    await renderPanel();
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    expect(screen.getByLabelText('Start time')).toHaveValue('07:00');
    fireEvent.click(screen.getByRole('button', { name: 'Friday' }));
    fireEvent.change(screen.getByLabelText('End time'), {
      target: { value: '15:30' },
    });
    fireEvent.click(save);
    await waitFor(() => expect(setDocMock).toHaveBeenCalledOnce());
    expect(setDocMock.mock.calls[0][0].path).toBe(
      'admin_settings/focus_sessions'
    );
    expect(setDocMock.mock.calls[0][1]).toEqual({
      window: {
        start: '07:00',
        end: '15:30',
        days: [1, 2, 3, 4],
        timeZone: 'America/Chicago',
      },
    });
    fireEvent.change(screen.getByLabelText('End time'), {
      target: { value: '06:00' },
    });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('locks Focus session hours for an org admin', async () => {
    authState.roleId = 'domain_admin';
    try {
      await renderPanel();
      expect(screen.getByLabelText('Start time')).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Monday' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    } finally {
      authState.roleId = 'super_admin';
    }
  });

  it('lets teachers opt in at the Beta level and keeps teachers who joined meanwhile', async () => {
    savedPermissions = [
      {
        featureId: 'scoreboard-custom-points',
        accessLevel: 'beta',
        enabled: true,
        betaUsers: ['a@x.org'],
      },
    ];
    liveDoc = { betaUsers: ['a@x.org', 'joined@x.org'] };
    await renderPanel();
    expandRow('scoreboard-custom-points', 'Scoreboard custom points');
    const row = screen.getByTestId('access-row-scoreboard-custom-points');
    fireEvent.click(
      within(row).getByRole('switch', {
        name: 'Let teachers opt in to Scoreboard custom points',
      })
    );
    fireEvent.click(
      within(row).getByRole('button', {
        name: 'Save Scoreboard custom points',
      })
    );
    await waitFor(() => expect(setDocMock).toHaveBeenCalled());
    expect(setDocMock.mock.calls[0][1]).toMatchObject({
      userOptIn: true,
      betaUsers: ['a@x.org', 'joined@x.org'],
    });
    expect(within(row).getByText('Opt-in')).toBeInTheDocument();
  });

  it('hides the opt-in switch below the Beta level', async () => {
    savedPermissions = [
      {
        featureId: 'scoreboard-custom-points',
        accessLevel: 'admin',
        enabled: true,
        betaUsers: [],
      },
    ];
    await renderPanel();
    expandRow('scoreboard-custom-points', 'Scoreboard custom points');
    expect(
      screen.queryByRole('switch', { name: /Let teachers opt in/ })
    ).toBeNull();
  });
});

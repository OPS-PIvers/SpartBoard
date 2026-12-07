import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ orgId: 'orono', user: { uid: 'me', email: 'me@x.org' } }),
}));
const confirm = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: confirm }),
}));
vi.mock('@/hooks/supportStaff/useSupportNotes', () => ({
  useLiveSupportNotesSource: () => ({
    load: () => Promise.reject(new Error('live source used')),
    save: () => Promise.reject(new Error('live source used')),
    connectDrive: () => Promise.resolve(false),
  }),
  refreshSupportNotesUnread: () => undefined,
}));

import type { SupportNotesResult } from '@/utils/supportStaff/contract';
import type { SupportNotesSource } from '@/utils/supportStaff/notes';
import { NotesTab, type NotesAnchors } from './NotesTab';

const a = (id: string) => ({ 'data-tour': id }) as never;
const ANCHORS: NotesAnchors = {
  retry: a('retry'),
  connect: a('connect'),
  text: a('text'),
  readers: a('readers'),
  reader: () => a('reader'),
  save: a('save'),
  reply: () => a('reply'),
  replyText: a('reply-text'),
  replySave: a('reply-save'),
  replyCancel: a('reply-cancel'),
  thread: () => a('thread'),
  edit: () => a('edit'),
  remove: () => a('remove'),
  editText: a('edit-text'),
  editSave: a('edit-save'),
  editCancel: a('edit-cancel'),
};

const result = (
  over: Partial<SupportNotesResult> = {}
): SupportNotesResult => ({
  notes: [
    {
      id: 'n1',
      replyTo: null,
      writerEmail: 'casey@x.org',
      writerName: 'Manager, Casey',
      mine: false,
      at: Date.UTC(2026, 10, 30, 18),
      editedAt: null,
      unread: false,
      readerUids: ['t1', 't2'],
      text: 'Read the passage aloud first.',
    },
    {
      id: 'n2',
      replyTo: null,
      writerEmail: 'casey@x.org',
      writerName: 'Manager, Casey',
      mine: false,
      at: Date.UTC(2026, 10, 29, 18),
      editedAt: null,
      unread: true,
      readerUids: ['t1'],
      text: null,
    },
  ],
  teacherUids: ['t1', 't2'],
  teacherNames: { t1: 'Lee, Jordan', t2: 'Okafor, Sam' },
  driveConnected: true,
  ...over,
});

function source(over: Partial<SupportNotesSource> = {}, res = result()) {
  const s: SupportNotesSource = {
    load: vi.fn(() => Promise.resolve(res)),
    save: vi.fn(() => Promise.resolve()),
    edit: vi.fn(() => Promise.resolve()),
    remove: vi.fn(() => Promise.resolve()),
    connectDrive: vi.fn(() => Promise.resolve(true)),
    ...over,
  };
  render(<NotesTab studentSourcedId="s1" anchors={ANCHORS} source={s} />);
  return s;
}

describe('NotesTab', () => {
  it('labels threads by author, opens the unread one and badges it', async () => {
    source();
    expect(
      await screen.findByText('This note is no longer available')
    ).toBeInTheDocument();
    expect(screen.getAllByText('Manager, Casey').length).toBeGreaterThan(1);
    expect(screen.getByText('1 new')).toBeInTheDocument();
    expect(screen.getByText(/To Lee, Jordan; Okafor, Sam/)).toBeInTheDocument();
    // The thread with nothing unread starts closed and opens on a tap.
    expect(screen.queryByText('Read the passage aloud first.')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { expanded: false })[0]);
    expect(
      screen.getByText('Read the passage aloud first.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('lets the writer edit and delete their own note', async () => {
    const mine = result();
    mine.notes[1] = { ...mine.notes[1], mine: true, text: 'Old text' };
    const s = source({}, mine);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Edit note'), {
      target: { value: 'New text' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.edit).toHaveBeenCalledWith('n2', 'New text'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(s.remove).toHaveBeenCalledWith('n2'));
    expect(confirm).toHaveBeenCalled();
  });

  it('asks for Google Drive before a first note, then shows the note field', async () => {
    const s = source({}, result({ driveConnected: false, notes: [] }));
    const connect = await screen.findByRole('button', {
      name: 'Connect Google Drive',
    });
    expect(screen.queryByLabelText('New note')).toBeNull();
    (s.load as ReturnType<typeof vi.fn>).mockResolvedValue(
      result({ notes: [] })
    );
    fireEvent.click(connect);
    expect(await screen.findByLabelText('New note')).toBeInTheDocument();
    expect(s.connectDrive).toHaveBeenCalledTimes(1);
  });

  it('saves a note to all teachers by default and to the selected ones when asked', async () => {
    const s = source();
    const field = await screen.findByLabelText('New note');
    fireEvent.change(field, { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() =>
      expect(s.save).toHaveBeenCalledWith({
        studentSourcedId: 's1',
        text: 'Hello',
      })
    );
    await waitFor(() => expect(field).toHaveValue(''));
    fireEvent.change(field, { target: { value: 'Again' } });
    fireEvent.change(screen.getByLabelText('To'), {
      target: { value: 'some' },
    });
    expect(screen.getByRole('button', { name: 'Save note' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Okafor, Sam'));
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() =>
      expect(s.save).toHaveBeenLastCalledWith({
        studentSourcedId: 's1',
        text: 'Again',
        teacherUids: ['t2'],
      })
    );
  });

  it('sends a reply to the note it answers', async () => {
    const s = source();
    fireEvent.click(
      (await screen.findAllByRole('button', { name: 'Reply' }))[0]
    );
    fireEvent.change(screen.getByLabelText('Reply'), {
      target: { value: 'Will do' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save reply' }));
    await waitFor(() =>
      expect(s.save).toHaveBeenCalledWith({
        studentSourcedId: 's1',
        text: 'Will do',
        replyTo: 'n2',
      })
    );
  });

  it('keeps the draft and asks for Drive when the save needs it', async () => {
    const s = source({
      save: vi.fn(() =>
        Promise.reject(
          Object.assign(new Error('x'), { details: { reason: 'needs-drive' } })
        )
      ),
    });
    fireEvent.change(await screen.findByLabelText('New note'), {
      target: { value: 'Keep me' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(
      await screen.findByRole('button', { name: 'Connect Google Drive' })
    ).toBeInTheDocument();
    expect(s.save).toHaveBeenCalledTimes(1);
  });
});

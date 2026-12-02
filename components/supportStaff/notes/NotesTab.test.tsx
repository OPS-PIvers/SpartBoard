import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ orgId: 'orono', user: { uid: 'me', email: 'me@x.org' } }),
}));
vi.mock('@/hooks/useStaffDirectory', () => ({
  useStaffDirectory: () => ({
    staff: [{ email: 'casey@x.org', name: 'Casey Manager' }],
    load: () => undefined,
  }),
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
};

const result = (
  over: Partial<SupportNotesResult> = {}
): SupportNotesResult => ({
  notes: [
    {
      id: 'n1',
      replyTo: null,
      writerEmail: 'casey@x.org',
      mine: false,
      at: Date.UTC(2026, 10, 30, 18),
      readerUids: ['t1', 't2'],
      text: 'Read the passage aloud first.',
    },
    {
      id: 'n2',
      replyTo: null,
      writerEmail: 'casey@x.org',
      mine: false,
      at: Date.UTC(2026, 10, 29, 18),
      readerUids: ['t1'],
      text: null,
    },
  ],
  teacherUids: ['t1', 't2'],
  teacherNames: { t1: 'Jordan Lee', t2: 'Sam Okafor' },
  driveConnected: true,
  ...over,
});

function source(over: Partial<SupportNotesSource> = {}, res = result()) {
  const s: SupportNotesSource = {
    load: vi.fn(() => Promise.resolve(res)),
    save: vi.fn(() => Promise.resolve()),
    connectDrive: vi.fn(() => Promise.resolve(true)),
    ...over,
  };
  render(<NotesTab studentSourcedId="s1" anchors={ANCHORS} source={s} />);
  return s;
}

describe('NotesTab', () => {
  it('shows a note, its readers, and a note whose file is gone', async () => {
    source();
    expect(
      await screen.findByText('Read the passage aloud first.')
    ).toBeInTheDocument();
    expect(screen.getAllByText('Casey Manager')).toHaveLength(2);
    expect(screen.getByText(/To Jordan Lee, Sam Okafor/)).toBeInTheDocument();
    expect(
      screen.getByText('This note is no longer available')
    ).toBeInTheDocument();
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
    fireEvent.click(screen.getByLabelText('Sam Okafor'));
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
        replyTo: 'n1',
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

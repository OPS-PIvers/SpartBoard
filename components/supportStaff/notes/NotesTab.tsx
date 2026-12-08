import { Button } from '@/components/common/Button';
import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import {
  refreshSupportNotesUnread,
  useLiveSupportNotesSource,
} from '@/hooks/supportStaff/useSupportNotes';
import { GoogleDriveIcon } from '@/components/common/GoogleDriveIcon';
import { CaseloadMessage } from '@/components/supportStaff/caseload/CaseloadMessage';
import { logError } from '@/utils/logError';
import {
  SUPPORT_NOTE_MAX_TEXT,
  staffLastFirst,
  type SupportNoteRow,
  type SupportNotesResult,
} from '@/utils/supportStaff/contract';
import {
  needsDrive,
  threadActivity,
  threadSupportNotes,
  threadUnread,
  type SupportNoteThread,
  type SupportNotesSource,
} from '@/utils/supportStaff/notes';
import { Checkbox } from '@/components/common/Checkbox';

const WHEN = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';
const PRIMARY =
  'inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-brand-blue-primary px-4 text-sm font-semibold text-white hover:bg-brand-blue-dark disabled:opacity-50';
const LINK =
  'inline-flex min-h-[32px] items-center rounded-sm text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary disabled:opacity-50';
const DANGER_LINK =
  'inline-flex min-h-[32px] items-center rounded-sm text-sm font-semibold text-brand-red-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-red-primary disabled:opacity-50';

export interface NotesAnchors {
  retry: TourAnchorAttrs;
  connect: TourAnchorAttrs;
  text: TourAnchorAttrs;
  readers: TourAnchorAttrs;
  reader: (index: number) => TourAnchorAttrs;
  save: TourAnchorAttrs;
  reply: (index: number) => TourAnchorAttrs;
  replyText: TourAnchorAttrs;
  replySave: TourAnchorAttrs;
  replyCancel: TourAnchorAttrs;
  /** Opens or closes a thread; keyed by the thread's row. */
  thread: (index: number) => TourAnchorAttrs;
  /** Keyed by the thread's row, then the reply's. */
  edit: (key: string) => TourAnchorAttrs;
  remove: (key: string) => TourAnchorAttrs;
  editText: TourAnchorAttrs;
  editSave: TourAnchorAttrs;
  editCancel: TourAnchorAttrs;
}

const nameOf = (row: SupportNoteRow) =>
  row.writerName || staffLastFirst('', row.writerEmail);

/** Threads with something unread start open; with nothing unread, the newest one does. */
const startOpen = (threads: SupportNoteThread[]): Set<string> => {
  const unread = threads.filter((t) => threadUnread(t) > 0);
  return new Set(
    (unread.length > 0 ? unread : threads.slice(0, 1)).map((t) => t.note.id)
  );
};

/** One student's Support notes as threads, the same for Support staff and the student's teachers (CASELOAD_REDESIGN.md C13 to C17). */
export const NotesTab: React.FC<{
  studentSourcedId: string;
  anchors: NotesAnchors;
  /** Fixtures on the dev harness; absent means the live callables and the writer's own Drive. */
  source?: SupportNotesSource;
  /** Called after a note is saved, changed or deleted, so a host can refresh its summary. */
  onChange?: () => void;
}> = ({ studentSourcedId, anchors, source, onChange }) => {
  const live = useLiveSupportNotesSource();
  const notes = source ?? live;
  const { load } = notes;
  const { user } = useAuth();
  const { showConfirm } = useDialog();
  const [attempt, setAttempt] = useState(0);
  const key = `${studentSourcedId}\u0000${attempt}`;
  const [state, setState] = useState<{
    key: string;
    data: SupportNotesResult | null;
  }>({ key: '', data: null });
  const [draft, setDraft] = useState('');
  const [audience, setAudience] = useState<'all' | 'some'>('all');
  const [picked, setPicked] = useState<string[]>([]);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(
    null
  );
  // Set on the first load: threads with unread messages start open.
  const [open, setOpen] = useState<Set<string> | null>(null);
  // The first unread message as the notes first loaded; it keeps its highlight after the server marks it read.
  const [firstUnread, setFirstUnread] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Set when a save shows the stored Drive access is gone.
  const [driveLost, setDriveLost] = useState(false);
  const firstUnreadRef = useRef<HTMLDivElement | null>(null);
  const scrolled = useRef(false);

  useEffect(() => {
    let on = true;
    load(studentSourcedId).then(
      (data) => {
        if (!on) return;
        setState({ key, data });
        const threads = threadSupportNotes(data.notes);
        setOpen((prev) => prev ?? startOpen(threads));
        setFirstUnread((prev) => {
          if (prev) return prev;
          for (const t of threads)
            for (const m of [t.note, ...t.replies]) if (m.unread) return m.id;
          return null;
        });
        // Opening the notes cleared this student's marker.
        refreshSupportNotesUnread();
      },
      (err: unknown) => {
        logError('supportNotes.load', err);
        if (on) setState({ key, data: null });
      }
    );
    return () => {
      on = false;
    };
  }, [load, studentSourcedId, key]);

  // Brings the first unread message into view once, after it renders.
  useEffect(() => {
    const el = firstUnreadRef.current;
    if (!firstUnread || scrolled.current || !el) return;
    scrolled.current = true;
    el.scrollIntoView?.({ block: 'center' });
  }, [firstUnread, state]);

  if (state.key.split('\u0000')[0] !== studentSourcedId)
    return (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 size={20} className="animate-spin" aria-label="Loading" />
      </div>
    );
  const data = state.data;
  if (!data)
    return (
      <CaseloadMessage
        title="Notes didn't load."
        action={{
          label: 'Try again',
          onClick: () => setAttempt((n) => n + 1),
          anchor: anchors.retry,
        }}
      />
    );

  const teacher = (uid: string) => data.teacherNames[uid] || 'Teacher';
  const toLine = (row: SupportNoteRow) =>
    row.readerUids
      .filter((uid) => uid !== user?.uid)
      .map(teacher)
      .join('; ');
  const connected = data.driveConnected && !driveLost;
  const threads = threadSupportNotes(data.notes);
  const openIds = open ?? new Set<string>();

  const toggle = (id: string) => {
    const next = new Set(openIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };

  const after = () => {
    setAttempt((n) => n + 1);
    onChange?.();
  };

  const run = async (
    what: string,
    task: () => Promise<void>,
    failed: string,
    done: () => void
  ) => {
    setBusy(true);
    setError('');
    try {
      await task();
      done();
      after();
    } catch (err) {
      logError(`supportNotes.${what}`, err);
      if (needsDrive(err)) setDriveLost(true);
      else setError(failed);
    } finally {
      setBusy(false);
    }
  };

  const send = (text: string, parent: string | null) =>
    run(
      'save',
      () =>
        notes.save({
          studentSourcedId,
          text,
          ...(parent ? { replyTo: parent } : {}),
          ...(!parent && audience === 'some' ? { teacherUids: picked } : {}),
        }),
      "Couldn't save this note. Try again.",
      () => {
        if (parent) {
          setReply('');
          setReplyTo(null);
          setOpen(new Set(openIds).add(parent));
        } else {
          setDraft('');
          setAudience('all');
          setPicked([]);
        }
      }
    );

  const saveEdit = () => {
    if (!editing) return;
    const { id, text } = editing;
    void run(
      'edit',
      () => notes.edit(id, text),
      "Couldn't save this change. Try again.",
      () => setEditing(null)
    );
  };

  const remove = async (row: SupportNoteRow, replies: number) => {
    const isReply = row.replyTo !== null;
    const ok = await showConfirm(
      isReply
        ? 'This reply will be deleted for everyone who can read it.'
        : replies > 0
          ? `This note and its ${replies === 1 ? 'reply' : `${replies} replies`} will be deleted for everyone who can read them.`
          : 'This note will be deleted for everyone who can read it.',
      {
        title: isReply ? 'Delete reply?' : 'Delete note?',
        variant: 'danger',
        confirmLabel: 'Delete',
      }
    );
    if (!ok) return;
    await run(
      'delete',
      () => notes.remove(row.id),
      "Couldn't delete this note. Try again.",
      () => undefined
    );
  };

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      if (await notes.connectDrive()) {
        setDriveLost(false);
        setAttempt((n) => n + 1);
      } else setError("Google Drive didn't connect. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const tooLong = (text: string) => text.length > SUPPORT_NOTE_MAX_TEXT;
  const canSave =
    !busy &&
    draft.trim() !== '' &&
    !tooLong(draft) &&
    (audience === 'all' || picked.length > 0);

  const message = (
    row: SupportNoteRow,
    rowKey: string,
    replies: number
  ): React.ReactNode => {
    const highlight = row.id === firstUnread || row.unread;
    const isEditing = editing?.id === row.id;
    return (
      <div
        ref={row.id === firstUnread ? firstUnreadRef : undefined}
        className={`-mx-3 flex flex-col gap-1 rounded-lg px-3 py-2 ${
          highlight ? 'bg-brand-blue-lighter' : ''
        }`}
      >
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
          <span className="font-semibold text-slate-800">{nameOf(row)}</span>
          <span>{WHEN.format(row.at)}</span>
          {row.editedAt !== null && (
            <span title={WHEN.format(row.editedAt)}>Edited</span>
          )}
          {highlight && (
            <span className="font-bold text-brand-blue-primary">New</span>
          )}
        </p>
        {isEditing ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && editing.text.trim() !== '') saveEdit();
            }}
          >
            <textarea
              {...anchors.editText}
              aria-label="Edit note"
              value={editing.text}
              onChange={(e) => setEditing({ id: row.id, text: e.target.value })}
              rows={3}
              maxLength={SUPPORT_NOTE_MAX_TEXT}
              className={FIELD}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                disabled={busy || editing.text.trim() === ''}
                {...anchors.editSave}
                textCase="sentence"
                className="min-h-[40px]"
              >
                {busy && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                )}
                Save
              </Button>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setError('');
                }}
                {...anchors.editCancel}
                className={LINK}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : row.text === null ? (
          <p className="text-sm italic text-slate-500">
            This note is no longer available
          </p>
        ) : (
          <p className="whitespace-pre-wrap break-words text-sm text-slate-900">
            {row.text}
          </p>
        )}
        {row.mine && !isEditing && (
          <div className="flex flex-wrap gap-4">
            {connected && row.text !== null && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditing({ id: row.id, text: row.text ?? '' });
                  setReplyTo(null);
                  setError('');
                }}
                {...anchors.edit(rowKey)}
                className={LINK}
              >
                Edit
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove(row, replies)}
              {...anchors.remove(rowKey)}
              className={DANGER_LINK}
            >
              Delete
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex w-full flex-col gap-6">
      {connected ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) void send(draft, null);
          }}
        >
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-800">
            New note
            <textarea
              {...anchors.text}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              maxLength={SUPPORT_NOTE_MAX_TEXT}
              className={`${FIELD} font-normal`}
            />
          </label>
          {audience === 'some' && (
            <ul className="scroll-inset flex max-h-56 flex-col overflow-y-auto rounded-lg border border-slate-200 bg-white py-1">
              {data.teacherUids.map((uid, i) => (
                <li key={uid}>
                  <label className="flex min-h-[40px] items-center gap-2.5 px-3 text-sm text-slate-800">
                    <Checkbox
                      anchor={anchors.reader(i)}
                      checked={picked.includes(uid)}
                      onChange={(checked) =>
                        setPicked((p) =>
                          checked ? [...p, uid] : p.filter((x) => x !== uid)
                        )
                      }
                    />
                    <span className="min-w-0 break-words">{teacher(uid)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {data.teacherUids.length > 1 && (
              <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
                To
                <select
                  {...anchors.readers}
                  value={audience}
                  onChange={(e) =>
                    setAudience(e.target.value === 'some' ? 'some' : 'all')
                  }
                  className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-800"
                >
                  <option value="all">All teachers</option>
                  <option value="some">Select teachers</option>
                </select>
              </label>
            )}
            {data.teacherUids.length === 1 && (
              <p className="text-sm text-slate-600">
                To {teacher(data.teacherUids[0])}
              </p>
            )}
            <button
              type="submit"
              disabled={!canSave}
              {...anchors.save}
              className={`${PRIMARY} ml-auto`}
            >
              {busy && !replyTo && !editing && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              )}
              Save note
            </button>
          </div>
          {error && !replyTo && !editing && (
            <p role="alert" className="text-sm text-brand-red-primary">
              {error}
            </p>
          )}
        </form>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <div className="flex items-start gap-3">
            <GoogleDriveIcon className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Connect Google Drive to write notes
              </p>
              <p className="text-sm text-slate-600">
                Notes are saved in your Google Drive.
              </p>
            </div>
          </div>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void connect()}
            {...anchors.connect}
            textCase="sentence"
            className="min-h-[40px]"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Connect Google Drive
          </Button>
          {error && (
            <p role="alert" className="text-sm text-brand-red-primary">
              {error}
            </p>
          )}
        </div>
      )}

      {threads.length === 0 ? (
        <CaseloadMessage title="No notes yet" />
      ) : (
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {threads.map((thread, i) => {
            const { note, replies } = thread;
            const isOpen = openIds.has(note.id);
            const unread = threadUnread(thread);
            const to = toLine(note);
            const panelId = `support-note-${note.id}`;
            return (
              <li key={note.id} className="flex flex-col">
                <button
                  type="button"
                  onClick={() => toggle(note.id)}
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? panelId : undefined}
                  {...anchors.thread(i)}
                  className="flex min-h-[48px] w-full items-center gap-3 py-2.5 text-left hover:bg-slate-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary"
                >
                  <ChevronRight
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                      isOpen ? 'rotate-90' : ''
                    }`}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-slate-900">
                      {nameOf(note)}
                    </span>
                    <span className="block break-words text-xs text-slate-500">
                      {WHEN.format(threadActivity(thread))}
                      {replies.length > 0 &&
                        ` · ${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}`}
                      {to ? ` · To ${to}` : ''}
                    </span>
                  </span>
                  {unread > 0 && (
                    <span className="shrink-0 rounded-full bg-brand-blue-primary px-2 py-0.5 text-xs font-bold text-white">
                      {unread} new
                    </span>
                  )}
                </button>
                {isOpen && (
                  <div
                    id={panelId}
                    className="flex flex-col gap-2 pb-4 pl-7 pr-3"
                  >
                    {message(note, `row-${i}`, replies.length)}
                    {replies.length > 0 && (
                      <ul className="flex flex-col gap-1 border-l-2 border-slate-200 pl-4">
                        {replies.map((r, j) => (
                          <li key={r.id}>
                            {message(r, `row-${i}-${j + 1}`, 0)}
                          </li>
                        ))}
                      </ul>
                    )}
                    {error &&
                      (replyTo === note.id ||
                        [note, ...replies].some(
                          (m) => m.id === editing?.id
                        )) && (
                        <p
                          role="alert"
                          className="text-sm text-brand-red-primary"
                        >
                          {error}
                        </p>
                      )}
                    {replyTo === note.id ? (
                      <form
                        className="flex flex-col gap-2 pl-4"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!busy && reply.trim() !== '')
                            void send(reply, note.id);
                        }}
                      >
                        <textarea
                          {...anchors.replyText}
                          aria-label="Reply"
                          value={reply}
                          onChange={(e) => setReply(e.target.value)}
                          rows={3}
                          maxLength={SUPPORT_NOTE_MAX_TEXT}
                          className={FIELD}
                        />
                        <div className="flex flex-wrap items-center gap-3">
                          <Button
                            type="submit"
                            disabled={busy || reply.trim() === ''}
                            {...anchors.replySave}
                            textCase="sentence"
                            className="min-h-[40px]"
                          >
                            {busy && (
                              <Loader2
                                className="h-4 w-4 animate-spin"
                                aria-hidden
                              />
                            )}
                            Save reply
                          </Button>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTo(null);
                              setError('');
                            }}
                            {...anchors.replyCancel}
                            className={LINK}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      connected && (
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTo(note.id);
                            setReply('');
                            setEditing(null);
                            setError('');
                          }}
                          {...anchors.reply(i)}
                          className={`${LINK} self-start`}
                        >
                          Reply
                        </button>
                      )
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

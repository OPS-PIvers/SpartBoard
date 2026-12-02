import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import {
  refreshSupportNotesUnread,
  useLiveSupportNotesSource,
} from '@/hooks/supportStaff/useSupportNotes';
import { GoogleDriveIcon } from '@/components/common/GoogleDriveIcon';
import { CaseloadMessage } from '@/components/supportStaff/caseload/CaseloadMessage';
import { logError } from '@/utils/logError';
import {
  SUPPORT_NOTE_MAX_TEXT,
  type SupportNoteRow,
  type SupportNotesResult,
} from '@/utils/supportStaff/contract';
import {
  needsDrive,
  threadSupportNotes,
  type SupportNotesSource,
} from '@/utils/supportStaff/notes';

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
  'inline-flex min-h-[32px] items-center rounded-sm text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';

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
}

const Note: React.FC<{
  row: SupportNoteRow;
  who: string;
  to?: string;
}> = ({ row, who, to }) => (
  <div className="flex flex-col gap-1">
    <p className="text-xs text-slate-500">
      <span className="font-semibold text-slate-700">{who}</span>
      {' · '}
      {WHEN.format(row.at)}
      {to ? ` · To ${to}` : ''}
    </p>
    {row.text === null ? (
      <p className="text-sm italic text-slate-500">
        This note is no longer available
      </p>
    ) : (
      <p className="whitespace-pre-wrap break-words text-sm text-slate-900">
        {row.text}
      </p>
    )}
  </div>
);

/** One student's Support notes, the same for Support staff and the student's teachers (CASELOAD_REDESIGN.md C13 to C17). */
export const NotesTab: React.FC<{
  studentSourcedId: string;
  anchors: NotesAnchors;
  /** Fixtures on the dev harness; absent means the live callables and the writer's own Drive. */
  source?: SupportNotesSource;
}> = ({ studentSourcedId, anchors, source }) => {
  const live = useLiveSupportNotesSource();
  const notes = source ?? live;
  const { load } = notes;
  const { orgId, user } = useAuth();
  const { staff: directory, load: loadDirectory } = useStaffDirectory(orgId);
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Set when a save shows the stored Drive access is gone.
  const [driveLost, setDriveLost] = useState(false);

  useEffect(() => loadDirectory(), [loadDirectory]);
  useEffect(() => {
    let on = true;
    load(studentSourcedId).then(
      (data) => {
        if (!on) return;
        setState({ key, data });
        // Opening the tab cleared this student's marker.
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

  const myEmail = user?.email?.toLowerCase() ?? '';
  const nameOf = (row: SupportNoteRow) => {
    if (row.mine || row.writerEmail === myEmail) return 'You';
    const name = directory.find((d) => d.email === row.writerEmail)?.name ?? '';
    return name.length > 0 ? name : row.writerEmail;
  };
  const teacher = (uid: string) => data.teacherNames[uid] || 'Teacher';
  const toLine = (row: SupportNoteRow) =>
    row.readerUids
      .filter((uid) => uid !== user?.uid)
      .map(teacher)
      .join(', ');
  const connected = data.driveConnected && !driveLost;
  const threads = threadSupportNotes(data.notes);

  const send = async (text: string, parent: string | null) => {
    setBusy(true);
    setError('');
    try {
      await notes.save({
        studentSourcedId,
        text,
        ...(parent ? { replyTo: parent } : {}),
        ...(!parent && audience === 'some' ? { teacherUids: picked } : {}),
      });
      if (parent) {
        setReply('');
        setReplyTo(null);
      } else {
        setDraft('');
        setAudience('all');
        setPicked([]);
      }
      setAttempt((n) => n + 1);
    } catch (err) {
      logError('supportNotes.save', err);
      if (needsDrive(err)) setDriveLost(true);
      else setError("Couldn't save this note. Try again.");
    } finally {
      setBusy(false);
    }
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

  return (
    <div className="flex max-w-3xl flex-col gap-8">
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
              rows={4}
              maxLength={SUPPORT_NOTE_MAX_TEXT}
              className={`${FIELD} font-normal`}
            />
          </label>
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
          {audience === 'some' && (
            <ul className="scroll-inset flex max-h-56 flex-col overflow-y-auto rounded-lg border border-slate-200 bg-white py-1">
              {data.teacherUids.map((uid, i) => (
                <li key={uid}>
                  <label className="flex min-h-[40px] items-center gap-2.5 px-3 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      {...anchors.reader(i)}
                      checked={picked.includes(uid)}
                      onChange={(e) =>
                        setPicked((p) =>
                          e.target.checked
                            ? [...p, uid]
                            : p.filter((x) => x !== uid)
                        )
                      }
                      className="h-4 w-4 accent-brand-blue-primary"
                    />
                    <span className="min-w-0 break-words">{teacher(uid)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={!canSave}
              {...anchors.save}
              className={PRIMARY}
            >
              {busy && !replyTo && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              )}
              Save note
            </button>
            {error && !replyTo && (
              <p role="alert" className="text-sm text-brand-red-primary">
                {error}
              </p>
            )}
          </div>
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
          <button
            type="button"
            disabled={busy}
            onClick={() => void connect()}
            {...anchors.connect}
            className={PRIMARY}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Connect Google Drive
          </button>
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
          {threads.map(({ note, replies }, i) => (
            <li key={note.id} className="flex flex-col gap-3 py-4">
              <Note row={note} who={nameOf(note)} to={toLine(note)} />
              {replies.length > 0 && (
                <ul className="flex flex-col gap-3 border-l-2 border-slate-200 pl-4">
                  {replies.map((r) => (
                    <li key={r.id}>
                      <Note row={r} who={nameOf(r)} />
                    </li>
                  ))}
                </ul>
              )}
              {replyTo === note.id ? (
                <form
                  className="flex flex-col gap-2 pl-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!busy && reply.trim() !== '') void send(reply, note.id);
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
                    <button
                      type="submit"
                      disabled={busy || reply.trim() === ''}
                      {...anchors.replySave}
                      className={PRIMARY}
                    >
                      {busy && (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      )}
                      Save reply
                    </button>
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
                    {error && (
                      <p
                        role="alert"
                        className="text-sm text-brand-red-primary"
                      >
                        {error}
                      </p>
                    )}
                  </div>
                </form>
              ) : (
                connected && (
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTo(note.id);
                      setReply('');
                      setError('');
                    }}
                    {...anchors.reply(i)}
                    className={`${LINK} self-start`}
                  >
                    Reply
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

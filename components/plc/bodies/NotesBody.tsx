import { Button } from '@/components/common/Button';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import { useTranslation } from 'react-i18next';
import {
  CalendarClock,
  ChevronDown,
  ExternalLink,
  FileText,
  PanelLeftClose,
  Plus,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { Plc, PlcActionItem, PlcDoc, PlcNote, PlcRecording } from '@/types';
import { usePlcDocs } from '@/hooks/usePlcDocs';
import { usePlcNoteGoogleDoc } from '@/hooks/usePlcNoteGoogleDoc';
import { useClickOutside } from '@/hooks/useClickOutside';
import { PlcAddDocModal } from '@/components/plc/docs/PlcAddDocModal';
import {
  convertToEmbedUrl,
  ensureProtocol,
  withGoogleDocsToolbar,
} from '@/utils/urlHelpers';
import { useDialog } from '@/context/useDialog';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useCanEditPlcContent } from '@/context/usePlcContext';
import { PlcNoteVersionConflictError, usePlcNotes } from '@/hooks/usePlcNotes';
import { usePlcNoteCrdt } from '@/hooks/usePlcNoteCrdt';
import { noteTitle } from '@/utils/plcNoteCrdt';
import {
  captureCaret,
  restoreCaret,
  type CapturedCaret,
} from '@/utils/plcNoteCaret';
import { usePlcSoftDelete } from '@/hooks/usePlcTrash';
import { logError } from '@/utils/logError';
import { getPlcMembers } from '@/utils/plc';
import { PlcNoteRichEditor } from './PlcNoteRichEditor';
import { buildMeetingNoteTemplate } from './notesTemplate';
import { PlcViewerReadOnlyBadge } from '@/components/plc/viewer/PlcViewerReadOnlyBadge';
import { NoteActionItems } from '@/components/plc/notes/NoteActionItems';
import {
  ActionItemsPanel,
  ActionItemsRail,
  NotesRail,
  PanelResizer,
} from '@/components/plc/notes/NotesSidePanels';
import { useActionPanelWidth } from '@/hooks/usePlcActionPanelWidth';
import {
  useMeetingRecorder,
  type UseMeetingRecorderResult,
} from '@/hooks/useMeetingRecorder';
import { usePlcRecordings } from '@/hooks/usePlcRecordings';
import {
  livePlcRecordingForNote,
  plcRecordingDraftPending,
  plcRecordingsForNote,
} from '@/utils/plcRecording';
import {
  applyDraftToActionItems,
  applyDraftToBody,
  type MeetingNotesApplyMode,
} from '@/utils/plcMeetingNotes';
import { NoteRecordControl } from '@/components/plc/recording/NoteRecordControl';
import { NoteRecordings } from '@/components/plc/recording/NoteRecordings';
import { RecordingMeetingNotes } from '@/components/plc/notes/meetingNotes/RecordingMeetingNotes';
import { NoteBlocksReadOnly } from '@/components/plc/notes/NoteBlocksReadOnly';
import {
  noteBlocksNeedLiveData,
  noteDocBlocks,
} from '@/components/plc/notes/noteBlocksRead';
import { usePlcAssessments } from '@/hooks/usePlcAssessments';
import { usePlcAggregate } from '@/hooks/usePlcAggregate';
import { usePlcLearningTargets } from '@/hooks/useLearningTargets';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { usePageFrame } from '@/hooks/usePageFrame';
import { Spinner } from '@/components/common/Spinner';
import { formatMonthDayTimeOrBlank } from '@/utils/formatDates';

interface NotesBodyProps {
  plc: Plc;
  selectNoteId?: string | null;
  selectDocId?: string | null;
  selectNoteRequest?: number;
  selectDocRequest?: number;
  actionItemsHeading?: React.ReactNode;
}

type NotesListEntry =
  | { type: 'note'; id: string; at: number; note: PlcNote }
  | { type: 'doc'; id: string; at: number; doc: PlcDoc };

const SAVE_DEBOUNCE_MS = 500;

function actionItemsSignature(items: PlcActionItem[]): string {
  return items
    .map((i) =>
      [
        i.id,
        i.text,
        i.done ? 1 : 0,
        i.assigneeUid ?? '',
        i.dueAt ?? '',
        i.doneAt ?? '',
      ].join(':')
    )
    .join('|');
}

export const NotesBody: React.FC<NotesBodyProps> = (props) => {
  const recorder = useMeetingRecorder();
  return <NotesBodyInner {...props} recorder={recorder} />;
};

const NotesBodyInner: React.FC<
  NotesBodyProps & { recorder: UseMeetingRecorderResult }
> = ({
  plc,
  selectNoteId,
  selectDocId = null,
  selectNoteRequest = 0,
  selectDocRequest = 0,
  actionItemsHeading = null,
  recorder,
}) => {
  const framed = usePageFrame();
  const { t } = useTranslation();
  const { showConfirm } = useDialog();
  const { addToast } = useDashboard();
  const { user, canAccessFeature } = useAuth();
  const docsToolbar = canAccessFeature('plc-docs-toolbar');
  const [openPanel, setOpenPanel] = useState<'list' | 'actions'>('list');
  const [actionPanelWidth, setActionPanelWidth] = useActionPanelWidth();
  const currentUid = user?.uid ?? '';
  const canEdit = useCanEditPlcContent();
  const { notes, loading, createNote, updateNote, deleteNote, restoreNote } =
    usePlcNotes(plc.id);
  const { softDelete } = usePlcSoftDelete(plc.id);
  const { docs, updateDoc, deleteDoc, restoreDoc } = usePlcDocs(plc.id);
  const noteGoogleDoc = usePlcNoteGoogleDoc(plc);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [appliedSelectDoc, setAppliedSelectDoc] = useState<string | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [addDocOpen, setAddDocOpen] = useState(false);
  const newMenuRef = useRef<HTMLDivElement>(null);
  useClickOutside(newMenuRef, () => setNewMenuOpen(false));
  const docSelection = `${selectDocRequest}:${selectDocId}`;
  if (
    selectDocId != null &&
    docSelection !== appliedSelectDoc &&
    docs.some((d) => d.id === selectDocId)
  ) {
    setAppliedSelectDoc(docSelection);
    setSelectedDocId(selectDocId);
    setOpenPanel('actions');
  }
  const selectedDoc = docs.find((d) => d.id === selectedDocId) ?? null;
  const members = useMemo(() => getPlcMembers(plc), [plc]);
  const { recordings, deleteAudio } = usePlcRecordings(plc.id);
  const [recorderNoteId, setRecorderNoteId] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftActionItems, setDraftActionItems] = useState<PlcActionItem[]>([]);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPatchRef = useRef<{
    title?: string;
    body?: string;
    actionItems?: PlcActionItem[];
    kind?: 'meeting';
  }>({});
  const pendingNoteIdRef = useRef<string | null>(null);
  const pendingVersionRef = useRef<number | undefined>(undefined);
  const [pendingNoteId, setPendingNoteId] = useState<string | null>(null);
  const ownVersionRef = useRef<{ id: string; version: number } | null>(null);
  const inFlightSaveRef = useRef<Promise<void> | null>(null);

  const cleanBaselineRef = useRef<{
    title: string;
    body: string;
    actionItems: PlcActionItem[];
  }>({ title: '', body: '', actionItems: [] });

  const seedDraft = (content: {
    title: string;
    body: string;
    actionItems?: PlcActionItem[];
  }) => {
    const actionItems = content.actionItems ?? [];
    setDraftTitle(content.title);
    setDraftBody(content.body);
    setDraftActionItems(actionItems);
    cleanBaselineRef.current = {
      title: content.title,
      body: content.body,
      actionItems,
    };
  };

  const draftRef = useRef({
    title: draftTitle,
    body: draftBody,
    actionItems: draftActionItems,
  });
  const selectedIdRef = useRef(selectedId);

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  selectedIdRef.current = selectedId;

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  draftRef.current = {
    title: draftTitle,
    body: draftBody,
    actionItems: draftActionItems,
  };

  const draftIsClean =
    // eslint-disable-next-line react-hooks/refs -- clean baseline is set together with the draft state
    draftTitle === cleanBaselineRef.current.title &&
    // eslint-disable-next-line react-hooks/refs -- clean baseline is set together with the draft state
    draftBody === cleanBaselineRef.current.body &&
    actionItemsSignature(draftActionItems) ===
      // eslint-disable-next-line react-hooks/refs -- clean baseline is set together with the draft state
      actionItemsSignature(cleanBaselineRef.current.actionItems);

  const [seededFromList, setSeededFromList] = useState(false);
  if (!seededFromList && !loading && notes.length > 0 && selectedId === null) {
    setSeededFromList(true);
    const first = notes[0];
    if (first) {
      setSelectedId(first.id);
      // eslint-disable-next-line react-hooks/refs -- seedDraft resets the baseline while adjusting state
      seedDraft(first);
    }
  }

  const [appliedSelectNote, setAppliedSelectNote] = useState<string | null>(
    null
  );
  const noteSelection = `${selectNoteRequest}:${selectNoteId}`;
  if (
    selectNoteId != null &&
    noteSelection !== appliedSelectNote &&
    notes.some((n) => n.id === selectNoteId)
  ) {
    setAppliedSelectNote(noteSelection);
    const note = notes.find((n) => n.id === selectNoteId);
    if (note) {
      setSelectedDocId(null);
      setOpenPanel('actions');
      if (note.id !== selectedId) {
        setSelectedId(note.id);
        // eslint-disable-next-line react-hooks/refs -- seedDraft resets the baseline while adjusting state
        seedDraft(note);
      }
    }
  }

  const selectedNote = useMemo<PlcNote | null>(
    () => notes.find((n) => n.id === selectedId) ?? null,
    [notes, selectedId]
  );

  const noteBlocks = useMemo(() => selectedNote?.blocks ?? [], [selectedNote]);
  const blockNeeds = noteBlocksNeedLiveData(noteBlocks);
  const { assessments: blockAssessments } = usePlcAssessments(
    blockNeeds.results ? plc.id : null
  );
  const { aggregates: blockAggregates } = usePlcAggregate(
    blockNeeds.results ? plc.id : null
  );
  const { list: blockTargetList } = usePlcLearningTargets(
    blockNeeds.targets ? plc.id : null
  );
  const blockLive = useMemo(
    () => ({
      assessments: blockAssessments,
      aggregates: blockAggregates,
      targets: blockTargetList?.targets ?? [],
    }),
    [blockAssessments, blockAggregates, blockTargetList]
  );

  const collab = canEdit && !!selectedId;
  const titleFieldRef = useRef<HTMLInputElement>(null);
  const pendingCaretRef = useRef<{
    title: CapturedCaret | null;
  } | null>(null);

  const crdt = usePlcNoteCrdt({
    plcId: plc.id,
    noteId: collab ? selectedId : null,
    enabled: collab,
    onBeforeRemoteApply: (yDoc) => {
      pendingCaretRef.current = {
        title: captureCaret(noteTitle(yDoc), titleFieldRef.current),
      };
    },
  });

  useLayoutEffect(() => {
    const pending = pendingCaretRef.current;
    const yDoc = crdt.doc;
    if (!pending || !yDoc) return;
    pendingCaretRef.current = null;
    restoreCaret(noteTitle(yDoc), titleFieldRef.current, pending.title);
  }, [crdt.content, crdt.doc]);

  const [syncedSnapshot, setSyncedSnapshot] = useState<{
    id: string;
    lastEditedAt: number;
    version: number | undefined;
  } | null>(null);
  if (selectedNote && selectedNote.id !== syncedSnapshot?.id) {
    setSyncedSnapshot({
      id: selectedNote.id,
      lastEditedAt: selectedNote.lastEditedAt,
      version: selectedNote.version,
    });
    // eslint-disable-next-line react-hooks/refs -- seedDraft resets the baseline while adjusting state
    seedDraft(selectedNote);
  } else if (
    selectedNote &&
    syncedSnapshot &&
    selectedNote.lastEditedAt > syncedSnapshot.lastEditedAt &&
    pendingNoteId !== selectedNote.id &&
    draftIsClean
  ) {
    setSyncedSnapshot({
      id: selectedNote.id,
      lastEditedAt: selectedNote.lastEditedAt,
      version: selectedNote.version,
    });
    // eslint-disable-next-line react-hooks/refs -- seedDraft resets the baseline while adjusting state
    seedDraft(selectedNote);
  }

  const reloadCanonical = useCallback(
    (noteId: string) => {
      const canonical = notes.find((n) => n.id === noteId);
      if (!canonical) return;
      setSelectedId(noteId);
      seedDraft(canonical);
      setSyncedSnapshot({
        id: noteId,
        lastEditedAt: canonical.lastEditedAt,
        version: canonical.version,
      });
    },
    [notes]
  );
  const reloadRef = useRef(reloadCanonical);

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  reloadRef.current = reloadCanonical;

  const flushPendingSave = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const id = pendingNoteIdRef.current;
    const toSave = pendingPatchRef.current;
    const expectedVersion = pendingVersionRef.current;
    pendingPatchRef.current = {};
    pendingNoteIdRef.current = null;
    pendingVersionRef.current = undefined;
    setPendingNoteId(null);
    if (
      !id ||
      (toSave.title === undefined &&
        toSave.body === undefined &&
        toSave.actionItems === undefined &&
        toSave.kind === undefined)
    ) {
      return;
    }
    const sent = draftRef.current;
    let sentVersion: number | undefined;
    const send = () => {
      const own = ownVersionRef.current;
      sentVersion =
        expectedVersion !== undefined && own?.id === id
          ? Math.max(expectedVersion, own.version)
          : expectedVersion;
      return updateNote(id, toSave, { expectedVersion: sentVersion });
    };
    const prior = inFlightSaveRef.current;
    const write = prior ? prior.then(send) : send();
    const settled = write.then(
      () => undefined,
      () => undefined
    );
    inFlightSaveRef.current = settled;
    void settled.then(() => {
      if (inFlightSaveRef.current === settled) inFlightSaveRef.current = null;
    });
    void write
      .then(() => {
        if (sentVersion !== undefined) {
          ownVersionRef.current = { id, version: sentVersion + 1 };
        }
        if (selectedIdRef.current !== id) return;
        cleanBaselineRef.current = sent;
      })
      .catch((err: unknown) => {
        if (err instanceof PlcNoteVersionConflictError) {
          addToast(
            t('plcDashboard.notes.conflictMessage', {
              defaultValue:
                'A teammate edited this note while you were writing. Reload to see their changes. Your unsaved text is kept below.',
            }),
            'warning',
            {
              label: t('plcDashboard.notes.conflictReload', {
                defaultValue: 'Reload note',
              }),
              onClick: () => reloadRef.current(id),
            }
          );
          return;
        }
        logError('NotesBody.updateNote', err, { plcId: plc.id, noteId: id });
      });
  }, [updateNote, plc.id, addToast, t]);

  const cancelPendingSave = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingPatchRef.current = {};
    pendingNoteIdRef.current = null;
    pendingVersionRef.current = undefined;
    setPendingNoteId(null);
  }, []);

  useEffect(() => {
    return () => {
      flushPendingSave();
    };
  }, [flushPendingSave]);

  const scheduleSave = useCallback(
    (
      id: string,
      patch: {
        title?: string;
        body?: string;
        actionItems?: PlcActionItem[];
        kind?: 'meeting';
      },
      expectedVersion: number | undefined
    ) => {
      if (pendingNoteIdRef.current && pendingNoteIdRef.current !== id) {
        flushPendingSave();
      }
      pendingNoteIdRef.current = id;
      pendingVersionRef.current ??= expectedVersion;
      setPendingNoteId(id);
      pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        flushPendingSave();
      }, SAVE_DEBOUNCE_MS);
    },
    [flushPendingSave]
  );

  const [docItemsDraft, setDocItemsDraft] = useState<{
    docId: string;
    items: PlcActionItem[];
    base: PlcActionItem[];
  } | null>(null);
  const docItemsPendingRef = useRef<{
    docId: string;
    items: PlcActionItem[];
    base: PlcActionItem[];
  } | null>(null);
  const docItemsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushDocActionItems = useCallback(() => {
    if (docItemsTimerRef.current) clearTimeout(docItemsTimerRef.current);
    docItemsTimerRef.current = null;
    const pending = docItemsPendingRef.current;
    docItemsPendingRef.current = null;
    if (!pending) return;
    updateDoc(pending.docId, {
      actionItems: pending.items,
      actionItemsBase: pending.base,
    })
      .then(() =>
        setDocItemsDraft((cur) => {
          if (cur?.items === pending.items) return null;
          return cur?.docId === pending.docId
            ? { ...cur, base: pending.items }
            : cur;
        })
      )
      .catch((err: unknown) => {
        logError('NotesBody.docActionItems', err, {
          plcId: plc.id,
          docId: pending.docId,
        });
        addToast(
          t('plcDashboard.notes.saveFailed', {
            defaultValue: "Couldn't save your changes. Please try again.",
          }),
          'error'
        );
      });
  }, [updateDoc, plc.id, addToast, t]);
  useEffect(() => flushDocActionItems, [flushDocActionItems]);
  const handleDocActionItems = (docId: string, items: PlcActionItem[]) => {
    const base =
      docItemsDraft?.docId === docId
        ? docItemsDraft.base
        : (docs.find((d) => d.id === docId)?.actionItems ?? []);
    setDocItemsDraft({ docId, items, base });
    docItemsPendingRef.current = { docId, items, base };
    if (docItemsTimerRef.current) clearTimeout(docItemsTimerRef.current);
    docItemsTimerRef.current = setTimeout(
      flushDocActionItems,
      SAVE_DEBOUNCE_MS
    );
  };

  const handleCreate = async (kind: 'freeform' | 'meeting' = 'freeform') => {
    try {
      const body =
        kind === 'meeting'
          ? buildMeetingNoteTemplate({
              agenda: t('plcDashboard.notes.meeting.agenda', {
                defaultValue: 'Agenda',
              }),
              discussionNotes: t('plcDashboard.notes.meeting.discussionNotes', {
                defaultValue: 'Discussion Notes',
              }),
            })
          : '';
      const title =
        kind === 'meeting'
          ? t('plcDashboard.notes.meeting.label', {
              defaultValue: 'Meeting notes',
            })
          : '';
      const id = await createNote({ title, body, kind });
      setSelectedDocId(null);
      setSelectedId(id);
      seedDraft({ title, body });
      setSyncedSnapshot(null);
    } catch (err) {
      logError('NotesBody.createNote', err, { plcId: plc.id, kind });
      addToast(
        t('plcDashboard.notes.createFailed', {
          defaultValue: "Couldn't create that note. Please try again.",
        }),
        'error'
      );
    }
  };

  const handleDelete = async (note: PlcNote) => {
    const confirmed = await showConfirm(
      t('plcDashboard.notes.confirmDelete', {
        defaultValue: 'Move this note to Trash? You can restore it later.',
      }),
      {
        title: t('plcDashboard.notes.confirmDeleteTitle', {
          defaultValue: 'Delete note',
        }),
        variant: 'danger',
        confirmLabel: t('common.delete', { defaultValue: 'Delete' }),
      }
    );
    if (!confirmed) return;
    if (pendingNoteIdRef.current === note.id) {
      cancelPendingSave();
    }
    try {
      const baseVersion = note.version;
      await softDelete({
        type: 'note',
        id: note.id,
        title: note.title,
        runDelete: () => deleteNote(note.id, baseVersion),
        runRestore: () =>
          restoreNote(
            note.id,
            baseVersion === undefined ? undefined : baseVersion + 1
          ),
      });
      if (selectedId === note.id) {
        setSelectedId(null);
        seedDraft({ title: '', body: '' });
      }
    } catch (err) {
      logError('NotesBody.deleteNote', err, {
        plcId: plc.id,
        noteId: note.id,
      });
    }
  };

  const handleSelect = (id: string) => {
    flushPendingSave();
    flushDocActionItems();
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    setOpenPanel('actions');
    setSelectedDocId(null);
    setSelectedId(id);
    seedDraft(note);
    setSyncedSnapshot({
      id,
      lastEditedAt: note.lastEditedAt,
      version: note.version,
    });
  };

  const handleSelectDoc = (id: string) => {
    flushPendingSave();
    flushDocActionItems();
    setOpenPanel('actions');
    setSelectedDocId(id);
  };

  const handleDeleteDoc = async (doc: PlcDoc) => {
    try {
      await softDelete({
        type: 'doc',
        id: doc.id,
        title: doc.title,
        runDelete: () => deleteDoc(doc.id),
        runRestore: () => restoreDoc(doc.id),
      });
      if (selectedDocId === doc.id) setSelectedDocId(null);
    } catch (err) {
      logError('NotesBody.deleteDoc', err, { plcId: plc.id, docId: doc.id });
      addToast(
        t('plcDashboard.docs.deleteFailed', {
          defaultValue: "Couldn't remove that doc. Please try again.",
        }),
        'error'
      );
    }
  };

  const listEntries: NotesListEntry[] = [
    ...notes.map((note): NotesListEntry => ({
      type: 'note',
      id: note.id,
      at: note.lastEditedAt,
      note,
    })),
    ...docs.map((doc): NotesListEntry => ({
      type: 'doc',
      id: doc.id,
      at: doc.updatedAt,
      doc,
    })),
  ].sort((a, b) => b.at - a.at);

  if (loading && framed)
    return <PageSkeleton layout="list" className="h-full" />;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[300px] text-slate-400">
        <Spinner size="md" />
      </div>
    );
  }

  const isMeeting = selectedNote?.kind === 'meeting';

  const collabReady = collab && crdt.status === 'ready';
  const editorTitle = collab
    ? collabReady
      ? crdt.content.title
      : (selectedNote?.title ?? '')
    : draftTitle;
  const editorBody = collab
    ? collabReady
      ? crdt.content.body
      : (selectedNote?.body ?? '')
    : draftBody;

  const editorActionItems = collab
    ? collabReady
      ? crdt.content.actionItems
      : (selectedNote?.actionItems ?? [])
    : draftActionItems;
  const editorReadOnly = !canEdit || (collab && !collabReady);

  const handleBodyChange = (next: string) => {
    if (editorReadOnly || !selectedNote) return;
    if (collab) {
      crdt.setBody(next);
      return;
    }
    setDraftBody(next);
    scheduleSave(selectedNote.id, { body: next }, syncedSnapshot?.version);
  };

  const handleStartRecording = async () => {
    if (!selectedNote || !user || !canEdit) return;
    const note = selectedNote;
    setRecorderNoteId(note.id);
    if (note.kind !== 'meeting') {
      if (collab) {
        void updateNote(
          note.id,
          { kind: 'meeting' },
          { expectedVersion: note.version }
        ).catch((err: unknown) =>
          logError('NotesBody.recordingKind', err, { plcId: plc.id })
        );
      } else {
        scheduleSave(note.id, { kind: 'meeting' }, syncedSnapshot?.version);
      }
    }
    await recorder.start({
      plcId: plc.id,
      noteId: note.id,
      recorderUid: user.uid,
    });
  };

  const noteRecordings = selectedNote
    ? plcRecordingsForNote(recordings, selectedNote.id)
    : [];
  const aiNotesEnabled =
    canAccessFeature('gemini-functions') &&
    canAccessFeature('plc-meeting-ai-notes');
  const notesWithDraft = canEdit
    ? new Set(recordings.filter(plcRecordingDraftPending).map((r) => r.noteId))
    : new Set<string>();

  const handleApplyMeetingNotes = (
    recording: PlcRecording,
    mode: MeetingNotesApplyMode,
    owners: Record<string, string | null>
  ): Promise<void> => {
    const draft = recording.draft;
    if (!draft || !selectedNote || editorReadOnly) {
      return Promise.reject(new Error('Note is not editable.'));
    }
    const body = applyDraftToBody(editorBody, draft.markdown, mode);
    const actionItems = applyDraftToActionItems(
      editorActionItems,
      draft,
      owners,
      currentUid,
      Date.now()
    );
    if (collab) {
      crdt.setBody(body);
      crdt.setActionItems(actionItems);
      return Promise.resolve();
    }
    setDraftBody(body);
    setDraftActionItems(actionItems);
    scheduleSave(
      selectedNote.id,
      { body, actionItems },
      syncedSnapshot?.version
    );
    return Promise.resolve();
  };

  const handleOpenInDocs = async (note: PlcNote) => {
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await noteGoogleDoc.getOrCreateDocUrl(note, {
        title: editorTitle,
        body: editorBody,
        actionItems: editorActionItems,
        blocks: noteDocBlocks(note.blocks ?? [], blockLive, members, t),
      });
      if (tab) tab.location.href = url;
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      tab?.close();
      logError('NotesBody.openInDocs', err, { plcId: plc.id, noteId: note.id });
      addToast(
        t('plcDashboard.notes.googleDoc.failed', {
          defaultValue: "Couldn't open the Google Doc. Please try again.",
        }),
        'error'
      );
    }
  };

  const recordControl = selectedNote ? (
    <NoteRecordControl
      recorder={recorder}
      recorderNoteId={recorderNoteId}
      noteId={selectedNote.id}
      live={livePlcRecordingForNote(noteRecordings, selectedNote.id)}
      members={members}
      canRecord={canEdit}
      onStart={() => void handleStartRecording()}
    />
  ) : null;

  const noteActionItemsList = selectedNote ? (
    <NoteActionItems
      items={editorActionItems}
      members={members}
      canEdit={!editorReadOnly}
      currentUid={currentUid}
      onChange={(next) => {
        if (collab) {
          crdt.setActionItems(next);
          return;
        }
        setDraftActionItems(next);
        scheduleSave(
          selectedNote.id,
          { actionItems: next },
          syncedSnapshot?.version
        );
      }}
    />
  ) : null;
  const selectedDocActionItems = selectedDoc
    ? docItemsDraft?.docId === selectedDoc.id
      ? docItemsDraft.items
      : (selectedDoc.actionItems ?? [])
    : [];
  const sidePanelActionItems = selectedDoc ? (
    <NoteActionItems
      key={selectedDoc.id}
      items={selectedDocActionItems}
      members={members}
      canEdit={canEdit}
      currentUid={currentUid}
      onChange={(next) => handleDocActionItems(selectedDoc.id, next)}
    />
  ) : selectedNote ? (
    noteActionItemsList
  ) : (
    <p className="px-4 py-6 text-center text-xs text-slate-500">
      {t('plcDashboard.notes.sidePanels.pickNote', {
        defaultValue: 'Pick a note or doc.',
      })}
    </p>
  );
  const listOpen = openPanel === 'list';

  const newMenuItems = [
    {
      id: 'meeting',
      icon: CalendarClock,
      label: t('plcDashboard.notes.newMenu.meeting', {
        defaultValue: 'Meeting note',
      }),
      run: () => void handleCreate('meeting'),
    },
    {
      id: 'note',
      icon: StickyNote,
      label: t('plcDashboard.notes.newMenu.note', {
        defaultValue: 'Blank note',
      }),
      run: () => void handleCreate('freeform'),
    },
    {
      id: 'doc',
      icon: FileText,
      label: t('plcDashboard.notes.newMenu.googleDoc', {
        defaultValue: 'Link a Google Doc',
      }),
      run: () => setAddDocOpen(true),
    },
  ] as const;
  const notesList = (
    <aside className="flex flex-col overflow-hidden w-[260px] shrink-0 border-r border-slate-200">
      <div className="flex items-center justify-between px-3 border-b gap-1 h-14 shrink-0 border-slate-200">
        <SectionLabel as="h3" space="none">
          {t('plcDashboard.notes.heading', { defaultValue: 'Notes' })}
        </SectionLabel>
        <IconButton
          icon={<PanelLeftClose className="w-4 h-4" />}
          label={t('plcDashboard.notes.sidePanels.showActionItems', {
            defaultValue: 'Show action items',
          })}
          variant="brand-hover"
          size="xs"
          shape="rounded"
          className="ml-auto"
          {...tourAttr('plc-notes.header-show-actions')}
          onClick={() => setOpenPanel('actions')}
        />
        {canEdit && (
          <div ref={newMenuRef} className="relative">
            <Button
              {...tourAttr('plc-notes.new-menu')}
              type="button"
              onClick={() => setNewMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={newMenuOpen}
              size="xs"
            >
              <Plus className="w-3 h-3" />
              {t('plcDashboard.notes.newNote', { defaultValue: 'New' })}
              <ChevronDown className="w-3 h-3" />
            </Button>
            {newMenuOpen && (
              <MenuPanel className="absolute right-0 top-full z-20 mt-1 w-48">
                {/* eslint-disable-next-line react-hooks/refs -- menu run() callbacks only fire on click */}
                {newMenuItems.map(({ id, icon, label, run }) => (
                  <MenuRow
                    {...tourFieldAttr('plc-notes.new-menu-item', 'plc', id)}
                    key={id}
                    icon={icon}
                    label={label}
                    onClick={() => {
                      setNewMenuOpen(false);
                      run();
                    }}
                  />
                ))}
              </MenuPanel>
            )}
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto custom-scrollbar pb-2">
        {listEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center text-xs text-slate-500 py-10 px-4">
            <StickyNote className="w-7 h-7 text-slate-300 mb-2" />
            <p className="font-semibold text-slate-600">
              {t('plcDashboard.notes.emptyTitle', {
                defaultValue: 'No notes yet',
              })}
            </p>
          </div>
        ) : (
          <ul>
            {listEntries.map((entry) => {
              if (entry.type === 'doc') {
                const doc = entry.doc;
                const isActive = selectedDoc?.id === doc.id;
                return (
                  <li key={`doc-${doc.id}`}>
                    <button
                      {...tourFieldAttr('plc-notes.doc-select', 'plc', doc.id)}
                      type="button"
                      onClick={() => handleSelectDoc(doc.id)}
                      aria-pressed={isActive}
                      className={`w-full text-left px-3 py-2.5 border-b border-slate-100 transition-colors ${
                        isActive
                          ? 'bg-brand-blue-lighter/50'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <FileText
                          className="w-3 h-3 text-brand-blue-primary shrink-0"
                          aria-hidden
                        />
                        <div className="text-xs font-bold text-slate-800 truncate">
                          {doc.title}
                        </div>
                      </div>
                      <div className="text-xxs text-slate-500 truncate mt-0.5">
                        {t('plcDashboard.notes.googleDocRow', {
                          defaultValue: 'Google Doc',
                        })}
                      </div>
                      <div className="text-xxs text-slate-500 mt-1">
                        {formatMonthDayTimeOrBlank(doc.updatedAt)}
                      </div>
                    </button>
                  </li>
                );
              }
              const note = entry.note;
              const isActive = !selectedDoc && selectedId === note.id;
              return (
                <li key={note.id}>
                  <button
                    {...tourFieldAttr('plc-notes.note-select', 'plc', note.id)}
                    type="button"
                    onClick={() => handleSelect(note.id)}
                    aria-pressed={isActive}
                    className={`w-full text-left px-3 py-2.5 border-b border-slate-100 transition-colors ${
                      isActive
                        ? 'bg-brand-blue-lighter/50'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      {note.kind === 'meeting' && (
                        <CalendarClock
                          className="w-3 h-3 text-brand-blue-primary shrink-0"
                          aria-label={t('plcDashboard.notes.meeting.label', {
                            defaultValue: 'Meeting notes',
                          })}
                        />
                      )}
                      <div className="text-xs font-bold text-slate-800 truncate">
                        {note.title || (
                          <span className="italic text-slate-500">
                            {t('plcDashboard.notes.untitled', {
                              defaultValue: 'Untitled',
                            })}
                          </span>
                        )}
                      </div>
                      {notesWithDraft.has(note.id) && (
                        <span className="ml-auto shrink-0 text-xxs font-bold text-brand-blue-primary">
                          {t('plcDashboard.notes.meetingNotes.ready', {
                            defaultValue: 'Notes ready',
                          })}
                        </span>
                      )}
                    </div>
                    <div className="text-xxs text-slate-500 truncate mt-0.5">
                      {note.body
                        ? note.body.replace(/[#*_`>\\-]/g, '').slice(0, 60)
                        : t('plcDashboard.notes.empty', {
                            defaultValue: 'Empty note',
                          })}
                    </div>
                    <div className="text-xxs text-slate-500 mt-1">
                      {formatMonthDayTimeOrBlank(note.lastEditedAt)}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );

  const noteOpenInDocs = selectedNote && canEdit && (
    <button
      {...tourAttr('plc-notes.open-in-docs')}
      type="button"
      disabled={noteGoogleDoc.creatingNoteId === selectedNote.id}
      onClick={() => void handleOpenInDocs(selectedNote)}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-brand-blue-primary hover:bg-brand-blue-lighter/40 disabled:opacity-60 rounded-lg transition-colors shrink-0`}
    >
      {noteGoogleDoc.creatingNoteId === selectedNote.id ? (
        <Spinner size="xs" />
      ) : (
        <ExternalLink className="w-3.5 h-3.5" />
      )}
      {noteGoogleDoc.creatingNoteId === selectedNote.id
        ? t('plcDashboard.notes.googleDoc.creating', {
            defaultValue: 'Creating doc',
          })
        : t('plcDashboard.notes.googleDoc.open', {
            defaultValue: 'Open in Docs',
          })}
    </button>
  );

  const editor = (
    <main className="flex flex-col overflow-hidden flex-1 min-w-0">
      {selectedDoc ? (
        <>
          <div className="shrink-0 flex items-center gap-2 px-4 py-3 border-b border-slate-100">
            <FileText className="w-4 h-4 text-brand-blue-primary shrink-0" />
            <h3 className="min-w-0 truncate text-base font-bold text-slate-900">
              {selectedDoc.title}
            </h3>
            <a
              {...tourAttr('plc-notes.doc-link')}
              href={ensureProtocol(selectedDoc.url)}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-brand-blue-primary hover:bg-brand-blue-lighter/40 rounded-lg transition-colors shrink-0`}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {t('plcDashboard.notes.googleDoc.open', {
                defaultValue: 'Open in Docs',
              })}
            </a>
            <span className="flex-1" />
            {canEdit && (
              <IconButton
                icon={<Trash2 className="w-4 h-4" />}
                label={t('plcDashboard.docs.remove', {
                  defaultValue: 'Remove doc',
                })}
                variant="danger-hover"
                shape="square"
                className="shrink-0"
                {...tourAttr('plc-notes.doc-delete')}
                onClick={() => void handleDeleteDoc(selectedDoc)}
              />
            )}
          </div>
          <iframe
            key={selectedDoc.id}
            src={
              docsToolbar
                ? withGoogleDocsToolbar(
                    convertToEmbedUrl(ensureProtocol(selectedDoc.url))
                  )
                : convertToEmbedUrl(ensureProtocol(selectedDoc.url))
            }
            title={selectedDoc.title}
            className="flex-1 min-h-0 w-full border-0"
            sandbox="allow-scripts allow-forms allow-popups allow-same-origin"
            allow="clipboard-write"
          />
        </>
      ) : selectedNote ? (
        <>
          <div className="shrink-0 flex items-center gap-2 px-4 py-3 border-b border-slate-100">
            {isMeeting && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-blue-lighter/60 text-brand-blue-primary text-xxs font-bold uppercase tracking-wider shrink-0">
                <CalendarClock className="w-3 h-3" />
                {t('plcDashboard.notes.meeting.label', {
                  defaultValue: 'Meeting notes',
                })}
              </span>
            )}
            <input
              {...tourAttr('plc-notes.title')}
              type="text"
              ref={titleFieldRef}
              value={editorTitle}
              readOnly={editorReadOnly}
              onChange={(e) => {
                if (editorReadOnly) return;
                if (collab) {
                  crdt.setTitle(e.target.value);
                  return;
                }
                setDraftTitle(e.target.value);
                scheduleSave(
                  selectedNote.id,
                  { title: e.target.value },
                  syncedSnapshot?.version
                );
              }}
              placeholder={t('plcDashboard.notes.titlePlaceholder', {
                defaultValue: 'Note title',
              })}
              className="min-w-0 bg-transparent border-0 focus:ring-0 focus:outline-hidden text-base font-bold text-slate-900 placeholder:text-slate-300 p-0 max-w-full field-sizing-content"
            />
            {noteOpenInDocs}
            <span className="flex-1" />
            {!canEdit && recordControl}
            {canEdit && (
              <IconButton
                icon={<Trash2 className="w-4 h-4" />}
                label={t('plcDashboard.notes.deleteNote', {
                  defaultValue: 'Delete note',
                })}
                variant="danger-hover"
                shape="square"
                className="shrink-0"
                {...tourAttr('plc-notes.note-delete')}
                onClick={() => void handleDelete(selectedNote)}
              />
            )}
          </div>
          {/* Body, action items and recordings scroll together as one page. */}
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pb-4">
            <PlcNoteRichEditor
              key={selectedNote.id}
              value={editorBody}
              onChange={handleBodyChange}
              readOnly={editorReadOnly}
              showToolbar={canEdit}
              toolbarEnd={recordControl}
            />
            <NoteBlocksReadOnly
              body={editorBody}
              blocks={noteBlocks}
              members={members}
              live={blockLive}
            />
            <NoteRecordings
              plcId={plc.id}
              noteTitle={editorTitle}
              recordings={noteRecordings}
              members={members}
              canEdit={canEdit}
              onDeleteAudio={deleteAudio}
              renderExtra={(r) => (
                <RecordingMeetingNotes
                  plcId={plc.id}
                  recording={r}
                  label={t('plcDashboard.notes.meetingNotes.recordingN', {
                    defaultValue: 'Recording {{n}}',
                    n: noteRecordings.indexOf(r) + 1,
                  })}
                  members={members}
                  canEdit={!editorReadOnly}
                  aiEnabled={aiNotesEnabled}
                  onApply={handleApplyMeetingNotes}
                />
              )}
            />
          </div>
          <div className="shrink-0 px-4 py-2 border-t border-slate-100 text-xxs text-slate-500">
            {t('plcDashboard.notes.lastEdited', {
              defaultValue: 'Last edited {{when}}',
              when: formatMonthDayTimeOrBlank(selectedNote.lastEditedAt),
            })}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center h-full text-center text-slate-500 p-8">
          <StickyNote className="w-10 h-10 text-slate-300 mb-3" />
          <p className="text-sm font-bold text-slate-700 mb-1">
            {canEdit
              ? t('plcDashboard.notes.pickOrCreate', {
                  defaultValue: 'Select a note to edit, or create a new one.',
                })
              : t('plcDashboard.notes.pickToRead', {
                  defaultValue: 'Select a note to read.',
                })}
          </p>
          {canEdit ? (
            <div className="mt-3 flex items-center gap-2">
              <Button
                {...tourFieldAttr(
                  'plc-notes.new-note',
                  'plc',
                  'freeform-empty'
                )}
                type="button"
                onClick={() => void handleCreate('freeform')}
                size="sm"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('plcDashboard.notes.newNote', {
                  defaultValue: 'New note',
                })}
              </Button>
              <Button
                {...tourFieldAttr('plc-notes.new-note', 'plc', 'meeting-empty')}
                type="button"
                onClick={() => void handleCreate('meeting')}
                variant="secondary"
                size="sm"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                {t('plcDashboard.notes.meeting.newMeetingNote', {
                  defaultValue: 'New meeting note',
                })}
              </Button>
            </div>
          ) : (
            <div className="mt-3">
              <PlcViewerReadOnlyBadge
                note={t('plcDashboard.viewer.notesNote', {
                  defaultValue:
                    'Viewers can read notes and docs but can’t add or change them.',
                })}
              />
            </div>
          )}
        </div>
      )}
    </main>
  );

  const addDocModal = addDocOpen && (
    <PlcAddDocModal
      plc={plc}
      onClose={() => setAddDocOpen(false)}
      onCreated={(id) => {
        setAddDocOpen(false);
        handleSelectDoc(id);
      }}
    />
  );

  const openItemCount = (
    selectedDoc ? selectedDocActionItems : selectedNote ? editorActionItems : []
  ).filter((i) => !i.done).length;

  return (
    <div className="flex h-full min-h-[400px] bg-white overflow-hidden">
      {listOpen ? (
        notesList
      ) : (
        <NotesRail
          onOpen={() => setOpenPanel('list')}
          entries={listEntries.map((entry) =>
            entry.type === 'doc'
              ? {
                  key: `doc-${entry.id}`,
                  title: entry.doc.title,
                  icon: FileText,
                  active: selectedDoc?.id === entry.id,
                  onSelect: () => handleSelectDoc(entry.id),
                }
              : {
                  key: entry.id,
                  title:
                    entry.note.title ||
                    t('plcDashboard.notes.untitled', {
                      defaultValue: 'Untitled',
                    }),
                  icon:
                    entry.note.kind === 'meeting' ? CalendarClock : StickyNote,
                  active: !selectedDoc && selectedId === entry.id,
                  onSelect: () => handleSelect(entry.id),
                }
          )}
        />
      )}
      {editor}
      {listOpen ? (
        <ActionItemsRail
          count={openItemCount}
          onOpen={() => setOpenPanel('actions')}
        />
      ) : (
        <>
          <PanelResizer
            width={actionPanelWidth}
            onResize={setActionPanelWidth}
          />
          <ActionItemsPanel
            width={actionPanelWidth}
            onClose={() => setOpenPanel('list')}
            heading={actionItemsHeading}
          >
            {sidePanelActionItems}
          </ActionItemsPanel>
        </>
      )}
      {addDocModal}
    </div>
  );
};

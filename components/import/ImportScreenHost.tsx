import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { useImportInbox, type ImportInbox } from '@/hooks/useImportInbox';
import { useQuizDocumentImportGate } from '@/hooks/useQuizDocumentImportGate';
import { useImportConversionSettingsState } from '@/hooks/useImportConversionSettings';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import type { ConversionInput } from '@/utils/import/aiConversion';
import { BoardImportFlow } from './conversion/BoardImportFlow';
import { RubricImportFlow, type RubricImportJob } from './RubricImportFlow';
import { saveRubricDoc } from '@/hooks/useRubrics';
import { rubricFromSend } from '@/utils/import/rubricFromSend';
import { RUBRIC_AI_IMPORT_FEATURE } from '@/hooks/useRubricAiImport';
import {
  IMPORT_INBOX_EVENT,
  IMPORT_INBOX_PARAM,
  IMPORT_SEND_FEATURE,
  type ImportTarget,
} from '@/utils/import/contract';
import { ImportScreen } from './ImportScreen';
import { ImportInboxNotice } from '@/components/layout/ImportInboxNotice';
import { LazyChunkErrorBoundary } from '@/components/common/LazyChunkErrorBoundary';
import {
  closeImportScreen,
  offerImportHandoff,
  openImportScreen,
  useImportScreenRequest,
  type ImportDropPoint,
  type ImportScreenRequest,
  type PendingSource,
} from './importHandoff';
import {
  IMPORT_STRAIGHT_TO_BOARD_FEATURE,
  importAiOn,
  importSourceOffers,
} from '@/config/importConversion';
import {
  IMPORT_SOURCE_FEATURES,
  conversionInputFor,
  importSourceKind,
  importTypeOn,
  isForm,
  isRubricFile,
  importRoute,
  usesAi,
} from './importTargets';
import { readDroppedPage, type DroppedPage } from './fetchImportPage';
import type { ReferenceWidget } from './reference/referenceLanding';
import { usePhotoReference } from './reference/usePhotoReference';
import { pageSourceKind } from '@/utils/import/pageImages';
import {
  GOOGLE_FORMS_READONLY_SCOPE,
  fetchGoogleForm,
  formHasPictures,
  formToPollQuestions,
} from '@/utils/import/googleForms';
import { withPollQuestions } from '@/utils/pollQuestions';
import type { ImportInboxItem } from '@/utils/import/contract';
import type { PollConfig } from '@/types';

// A dropped link read on the server was never a Send, so nothing is removed for it.
const sentIdOf = (source: PendingSource): string | undefined =>
  source.readFromLink ? undefined : source.inboxItem?.id;

// The course checklist pulls in every library it saves to, so it loads only when opened.
const CourseImportHost = lazy(() =>
  import('./course/CourseImportHost').then((m) => ({
    default: m.CourseImportHost,
  }))
);

const QUIZ_DOCUMENT = /\.(pdf|docx|odt|rtf|tst)$/i;

// Without the Google Forms flag a sent form is just its page text.
const withoutForm = (item: ImportInboxItem): ImportInboxItem => {
  if (!item.form) return item;
  const rest = { ...item };
  delete rest.form;
  return rest;
};

function useFormsGate(inbox: ImportInbox): ImportInbox {
  const { canAccessFeature } = useAuth();
  if (canAccessFeature(IMPORT_SOURCE_FEATURES.form)) return inbox;
  return { ...inbox, items: inbox.items.map(withoutForm) };
}

interface ImportScreenHostProps {
  placeAt: (
    point: ImportDropPoint | undefined,
    w: number,
    h: number
  ) => { x: number; y: number };
  placePdf: (file: File, point?: ImportDropPoint) => void;
  placeNotebook: (file: File, point?: ImportDropPoint) => void;
}

type RubricJob = RubricImportJob & {
  id: string;
  sentId?: string;
};

interface BoardJob {
  id: string;
  input: ConversionInput;
  sentId?: string;
}

/** Shows Import on the board and sends the teacher's pick to a review screen or onto the board (D3, D4). */
export const ImportScreenHost: React.FC<ImportScreenHostProps> = (props) => {
  const request = useImportScreenRequest();
  const { user, canAccessFeature } = useAuth();
  const sendOn = canAccessFeature(IMPORT_SEND_FEATURE);
  const courseOn = canAccessFeature(IMPORT_SOURCE_FEATURES.course);
  const [courseFile, setCourseFile] = useState<File | null>(null);
  const inbox = useFormsGate(useImportInbox(user?.uid, sendOn));
  const [boardJob, setBoardJob] = useState<BoardJob | null>(null);
  const [rubricJob, setRubricJob] = useState<RubricJob | null>(null);
  const { addToast } = useDashboard();
  // The extension's "Open in SpartBoard" lands on /?importInbox=1 after a Send.
  useEffect(() => {
    const url = new URL(window.location.href);
    // Kept on the address until the flag has loaded, so a late isAdmin still opens it.
    if (!sendOn || url.searchParams.get(IMPORT_INBOX_PARAM) !== '1') return;
    url.searchParams.delete(IMPORT_INBOX_PARAM);
    window.history.replaceState(window.history.state, '', url.toString());
    openImportScreen();
  }, [sendOn]);
  // In a tab that is already open the extension fires this instead; cancelling it tells the extension it was heard.
  useEffect(() => {
    if (!sendOn) return;
    const onRequest = (event: Event) => {
      event.preventDefault();
      openImportScreen();
    };
    window.addEventListener(IMPORT_INBOX_EVENT, onRequest);
    return () => window.removeEventListener(IMPORT_INBOX_EVENT, onRequest);
  }, [sendOn]);
  return (
    <>
      <ImportInboxNotice
        items={inbox.items}
        suppressed={!!request}
        onOpen={() => openImportScreen()}
        onDiscard={(ids) => {
          for (const id of ids)
            void inbox.remove(id).catch((err: unknown) => {
              console.error('[Import] could not discard a sent page', err);
            });
        }}
      />
      {request && (
        <OpenImportScreen
          key={request.openId}
          request={request}
          inbox={inbox}
          onStartBoard={setBoardJob}
          onRubric={setRubricJob}
          onCourse={
            courseOn
              ? (file) => {
                  closeImportScreen();
                  setCourseFile(file);
                }
              : undefined
          }
          {...props}
        />
      )}
      {boardJob && (
        <BoardImportFlow
          key={boardJob.id}
          input={boardJob.input}
          onClose={() => setBoardJob(null)}
          onCreated={() => {
            const sentId = boardJob.sentId;
            if (!sentId) return;
            void inbox.remove(sentId).catch((err: unknown) => {
              console.error('[Import] could not remove a sent page', err);
            });
          }}
        />
      )}
      {rubricJob && user && (
        <RubricImportFlow
          key={rubricJob.id}
          job={rubricJob}
          onCancel={() => setRubricJob(null)}
          onError={(message) => addToast(message, 'error')}
          onSave={async (rubric) => {
            await saveRubricDoc(user.uid, rubric);
            setRubricJob(null);
            addToast(
              `“${rubric.title}” saved to your rubric library.`,
              'success'
            );
            const sentId = rubricJob.sentId;
            if (sentId)
              void inbox.remove(sentId).catch((err: unknown) => {
                console.error('[Import] could not remove a sent page', err);
              });
          }}
        />
      )}
      {courseFile && (
        <LazyChunkErrorBoundary>
          <Suspense fallback={null}>
            <CourseImportHost
              file={courseFile}
              onClose={() => setCourseFile(null)}
            />
          </Suspense>
        </LazyChunkErrorBoundary>
      )}
    </>
  );
};

const OpenImportScreen: React.FC<
  ImportScreenHostProps & {
    request: ImportScreenRequest;
    inbox: ImportInbox;
    onStartBoard: (job: BoardJob) => void;
    onRubric: (job: RubricJob) => void;
    onCourse?: (file: File) => void;
  }
> = ({
  request,
  inbox,
  onCourse,
  placeAt,
  placePdf,
  placeNotebook,
  onStartBoard,
  onRubric,
}) => {
  const { canAccessWidget, canAccessFeature, ensureGoogleScope } = useAuth();
  const outward = useViewAsOutward();
  const { settings, loaded: settingsLoaded } =
    useImportConversionSettingsState();
  // AI Conversions: each widget's switch, the AI flag, and never from a read-only view-as tab (the server checks again).
  const aiReady = canAccessFeature('gemini-functions') && !outward.locked;
  const aiOn = (target: ImportTarget): boolean =>
    aiReady &&
    importAiOn(settings, target) &&
    (target !== 'rubric' || canAccessFeature(RUBRIC_AI_IMPORT_FEATURE));
  const {
    activeDashboard,
    addWidget,
    updateWidget,
    addToast,
    isActiveBoardReadOnly,
  } = useDashboard();
  const canReadQuizDocuments = useQuizDocumentImportGate();
  const photo = usePhotoReference();
  const dropped = request.source;
  const droppedLink =
    dropped && !dropped.file && !dropped.inboxItem && dropped.url
      ? dropped.url
      : null;
  const [droppedPage, setDroppedPage] = useState<DroppedPage | null>(
    droppedLink && /^https?:\/\//i.test(droppedLink)
      ? { status: 'reading' }
      : null
  );
  const reading = droppedPage?.status === 'reading';
  // A dropped public link is read on the server so its content can become more than an Embed (D17).
  useEffect(() => {
    if (!droppedLink || !reading) return;
    let live = true;
    void readDroppedPage(droppedLink).then((page) => {
      if (live) setDroppedPage(page);
    });
    return () => {
      live = false;
    };
  }, [droppedLink, reading]);

  // The same gates the Quiz widget puts on its own import, so Import never offers what the review would refuse.
  const allowed = (target: ImportTarget, source: PendingSource): boolean => {
    const route = importRoute(target);
    if (!route) return false;
    if (!importTypeOn(target, canAccessFeature)) return false;
    // What each import offers (Previews > Import anything).
    if (!importSourceOffers(settings, importSourceKind(source), target))
      return false;
    if (route.widgetType && !canAccessWidget(route.widgetType)) return false;
    // A board from a page is Magic Layout's engine, so it follows that flag.
    if (target === 'board') return canAccessFeature('dashboard-layout');
    const name = source.file?.name ?? '';
    if (target === 'quiz' && (QUIZ_DOCUMENT.test(name) || isForm(source)))
      return canReadQuizDocuments;
    return true;
  };

  const removeSent = (id: string): void => {
    void inbox.remove(id).catch((err: unknown) => {
      console.error('[Import] could not remove a sent page', err);
    });
  };

  const placeWidget = (
    type: 'embed' | 'url',
    point: ImportDropPoint | undefined,
    config: Record<string, unknown>
  ): void => {
    const defaults = WIDGET_DEFAULTS[type];
    const w = defaults.w ?? 400;
    const h = defaults.h ?? 300;
    addWidget(type, {
      ...placeAt(point, w, h),
      config: { ...defaults.config, ...config },
    });
  };

  const refuseReadOnly = (): boolean => {
    if (activeDashboard && !isActiveBoardReadOnly) return false;
    addToast('Open one of your own boards to import.', 'error');
    return true;
  };

  // Hands a Source to a widget's review screen.
  const review = (source: PendingSource, target: ImportTarget): void => {
    const r = importRoute(target);
    if (!r?.widgetType) return;
    const widgetType = r.widgetType;
    const point = request.dropPoint;
    // Outside a drop, reuse one on this board; a Notebook shows the review only in its library.
    // An Activity Wall from a page gets its own widget, since one on the board may be showing a shared wall.
    const existing =
      point || target === 'activityWall'
        ? undefined
        : activeDashboard?.widgets.find(
            (w) =>
              w.type === widgetType &&
              !('activeNotebookId' in w.config && w.config.activeNotebookId)
          );
    let widgetId = existing?.id;
    if (existing?.minimized) updateWidget(existing.id, { minimized: false });
    if (!widgetId) {
      if (refuseReadOnly()) return;
      widgetId = crypto.randomUUID();
      const defaults = WIDGET_DEFAULTS[widgetType];
      addWidget(widgetType, {
        id: widgetId,
        ...(point ? placeAt(point, defaults.w ?? 400, defaults.h ?? 400) : {}),
      });
    }
    const sentId = sentIdOf(source);
    offerImportHandoff({
      widgetId,
      widgetType,
      target,
      source,
      ...(sentId ? { onSaved: () => removeSent(sentId) } : {}),
    });
  };

  // Puts a Reference widget on the board without touching the window, which may have reopened meanwhile.
  const putReference = (
    widget: ReferenceWidget,
    source: PendingSource
  ): void => {
    // The window only offers allowed widgets; this catches a permission change while it was open.
    if (!canAccessWidget(widget.type)) return;
    if (refuseReadOnly()) return;
    const defaults = WIDGET_DEFAULTS[widget.type];
    const w = widget.overrides.w ?? defaults.w ?? 400;
    const h = widget.overrides.h ?? defaults.h ?? 300;
    addWidget(widget.type, {
      ...widget.overrides,
      ...placeAt(request.dropPoint, w, h),
    });
    const sentId = sentIdOf(source);
    if (sentId) removeSent(sentId);
  };

  // A Reference widget built by the Embed check.
  const placeReference = (
    widget: ReferenceWidget,
    source: PendingSource
  ): void => {
    closeImportScreen();
    putReference(widget, source);
  };

  const placeSticker = async (file: File, source: PendingSource) => {
    closeImportScreen();
    if (refuseReadOnly()) return;
    const sticker = await photo.toSticker(file);
    if (sticker) putReference(sticker, source);
    else addToast('That picture couldn’t be added.', 'error');
  };

  // AI picks confirm in a view-as tab first, since importConvertV1 is outward.
  const convert = async (
    source: PendingSource,
    target: ImportTarget
  ): Promise<void> => {
    const r = importRoute(target);
    const input = conversionInputFor(source);
    // A rubric's PDF, Word file or picture is read by the AI itself.
    const file =
      r?.landing === 'library' && isRubricFile(source)
        ? source.file
        : undefined;
    if (!r || (!input && !file)) return;
    // A declined confirm leaves the window open, so the teacher keeps their list.
    if (outward.active && !(await outward.confirm('Import with AI'))) return;
    closeImportScreen();
    if (r.landing === 'library') {
      const sentId = sentIdOf(source);
      onRubric({
        id: crypto.randomUUID(),
        read: file ? { file } : { ...(input ? { input } : {}) },
        ...(sentId ? { sentId } : {}),
      });
      return;
    }
    if (r.landing === 'board' && input) {
      const sentId = sentIdOf(source);
      onStartBoard({
        id: crypto.randomUUID(),
        input,
        ...(sentId ? { sentId } : {}),
      });
      return;
    }
    if (input) review({ ...source, conversion: input }, target);
  };

  const placePoll = (source: PendingSource): void => {
    const form = source.inboxItem?.form;
    if (!form || refuseReadOnly()) return;
    const { questions, over } = formToPollQuestions(form);
    if (!questions.length) {
      addToast('No poll questions found in this Form.', 'error');
      return;
    }
    const defaults = WIDGET_DEFAULTS.poll;
    const base = (defaults.config ?? {}) as PollConfig;
    addWidget('poll', {
      ...placeAt(request.dropPoint, defaults.w ?? 400, defaults.h ?? 400),
      config: withPollQuestions(base, questions),
    });
    if (over > 0)
      addToast(
        '20 question limit reached. Additional questions were skipped.',
        'info'
      );
    else if (formHasPictures(form))
      addToast('Polls do not support images. Only text was imported.', 'info');
    const sentId = sentIdOf(source);
    if (sentId) removeSent(sentId);
  };

  // The consent popup is the first await, so the teacher's click still opens it.
  const importForm = async (
    source: PendingSource,
    target: 'quiz' | 'poll'
  ): Promise<void> => {
    const item = source.inboxItem;
    const form = item?.form;
    if (!item || !form) return;
    let read = null;
    if (form.formId && !outward.locked) {
      const token = await ensureGoogleScope(GOOGLE_FORMS_READONLY_SCOPE, {
        interactive: true,
      });
      if (token) read = await fetchGoogleForm(form.formId, token);
    }
    const resolved =
      read && read.form.items.length
        ? read
        : form.items.length
          ? { title: item.title, form }
          : null;
    closeImportScreen();
    if (!resolved) {
      addToast(
        'Form couldn’t be read. Open it in Google Forms and try sending it again.',
        'error'
      );
      return;
    }
    const next: PendingSource = {
      ...source,
      title: resolved.title,
      inboxItem: { ...item, title: resolved.title, form: resolved.form },
    };
    if (target === 'quiz') review(next, 'quiz');
    else placePoll(next);
  };

  const route = (source: PendingSource, target: ImportTarget): void => {
    const r = importRoute(target);
    if (!r) return;
    if ((target === 'quiz' || target === 'poll') && source.inboxItem?.form) {
      void importForm(source, target);
      return;
    }
    if (usesAi(target, source, aiOn)) {
      void convert(source, target);
      return;
    }
    if (r.landing === 'library') {
      const sent = source.inboxItem?.rubric;
      closeImportScreen();
      if (!sent) return;
      const sentId = sentIdOf(source);
      onRubric({
        id: crypto.randomUUID(),
        ready: rubricFromSend(
          sent,
          source.title ?? source.inboxItem?.title ?? ''
        ),
        ...(sentId ? { sentId } : {}),
      });
      return;
    }
    if (target === 'sticker' && source.file) {
      void placeSticker(source.file, source);
      return;
    }
    closeImportScreen();
    // Slides become Notebook pages through the Notebook widget's own review.
    const slides = !!source.file && pageSourceKind(source.file) !== null;
    if (r.landing === 'review' || (target === 'notebook' && slides)) {
      review(source, target);
      return;
    }
    if (r.landing === 'board') return;
    if (refuseReadOnly()) return;
    const point = request.dropPoint;
    let placed = true;
    if (target === 'pdf' && source.file) placePdf(source.file, point);
    else if (target === 'notebook' && source.file)
      placeNotebook(source.file, point);
    else if (target === 'embed' && source.url)
      placeWidget('embed', point, { url: source.url, mode: 'url' });
    else if (target === 'links' && source.url)
      placeWidget('url', point, {
        urls: [
          {
            id: crypto.randomUUID(),
            url: source.url,
            ...(source.title ? { title: source.title } : {}),
          },
        ],
      });
    else placed = false;
    const sentId = sentIdOf(source);
    if (placed && sentId) removeSent(sentId);
  };

  return (
    <ImportScreen
      isOpen
      onClose={closeImportScreen}
      initialSource={request.source}
      droppedPage={droppedPage}
      inboxItems={inbox.items}
      onRemoveInboxItem={removeSent}
      allowed={allowed}
      aiOn={aiOn}
      onContinue={route}
      onPlaceReference={placeReference}
      canAddLink={canAccessWidget('url') && canAccessFeature('import-link')}
      onCourse={
        isActiveBoardReadOnly || !settings.sources.course.enabled
          ? undefined
          : onCourse
      }
      straightToBoard={
        settingsLoaded && canAccessFeature(IMPORT_STRAIGHT_TO_BOARD_FEATURE)
      }
    />
  );
};

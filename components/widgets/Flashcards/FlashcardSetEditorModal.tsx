import React, {
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {
  AlertCircle,
  ArrowLeftRight,
  ClipboardPaste,
  GripVertical,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { FlashcardCard, FlashcardSet } from '@/types';
import { AuthContext } from '@/context/AuthContextValue';
import { expandAnswerRows, joinAnswerRows } from '@/utils/flashcardAnswerRows';
import { EditorModalShell } from '@/components/common/EditorModalShell';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { ImportAttributionLine } from '@/components/import/ImportAttributionLine';
import { useDialog } from '@/context/useDialog';
import { tourTypeAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
import { FlashcardLanguageField } from './FlashcardLanguageField';
import { FlashcardSetTargetsField } from './FlashcardSetTargetsField';
import {
  DETECT_MIN_CARDS,
  detectFlashcardLanguage,
} from './utils/detectFlashcardLanguage';
import { DEFAULT_QUIZ_LANGUAGE } from '@/config/quizReadAloud';
import { PasteImportDrawer } from './PasteImportDrawer';
import { SpeakReviewList } from './speak/SpeakReviewList';
import { SortableCardRow } from './SortableCardRow';
import type { CardImageUploader } from './useCardImage';
import type { SpeakLookupCall } from './speak/lookupSpeakReferences';
import {
  cleanFlashcards,
  flashcardSetIncompleteReason,
  useFlashcardEditorState,
} from './useFlashcardEditorState';
import { FlashcardAiOverlay } from './FlashcardAiOverlay';
import { useFlashcardAiDraft } from './useFlashcardAiDraft';

interface FlashcardSetEditorModalProps {
  set: FlashcardSet;
  /** Not saved yet: an untouched new set is never written, a prefilled one (paste, import) is. */
  isNew: boolean;
  /** Writes the set. `final` is the write on Close, which also refreshes open Study assignments. */
  onPersist: (set: FlashcardSet, options: { final: boolean }) => Promise<void>;
  onClose: () => void;
  /** Offers Draft with AI. */
  aiEnabled: boolean;
  /** Tests inject the reference lookup. */
  speakLookup?: SpeakLookupCall;
  /** Shows the editor as a page with a back arrow (the Library page). */
  asPage?: { backLabel: string };
}

const DETECT_DELAY_MS = 800;

const COLUMN_ICON = {
  width: 'min(17px, 4.5cqmin)',
  height: 'min(17px, 4.5cqmin)',
} as const;

/** The Flashcards set editor in Quiz's dialog: inline term and definition rows, saved as you type. */
export const FlashcardSetEditorModal: React.FC<
  FlashcardSetEditorModalProps
> = ({ set, isNew, onPersist, onClose, aiEnabled, speakLookup, asPage }) => {
  const { t } = useTranslation();
  const state = useFlashcardEditorState(set, speakLookup);
  const {
    title,
    setTitle,
    description,
    setDescription,
    targets,
    setTargets,
    termLanguage,
    setTermLanguage,
    definitionLanguage,
    setDefinitionLanguage,
    cards,
    setCards,
    error,
    setError,
    notice,
    speakOn,
    speakRow,
    confirmSpeakCard,
    checkingCount,
    voiceFill,
    updateCard,
    insertCardAfter,
    removeCard,
    swapSides,
    appendCards,
    lookupReferences,
    composeSet,
  } = state;
  const auth = useContext(AuthContext);
  const driveToken = auth?.googleAccessToken;
  const refreshDriveToken = auth?.refreshGoogleToken;
  // Pictures live in the teacher's Drive, so the picker needs Drive connected.
  const uploadImage: CardImageUploader | null =
    driveToken && refreshDriveToken
      ? async (file) => {
          const [images, { GoogleDriveService }] = await Promise.all([
            import('@/utils/flashcardImages'),
            import('@/utils/googleDriveService'),
          ]);
          const blob = await images.prepareFlashcardImage(file);
          if (!blob) return null;
          const drive = new GoogleDriveService(driveToken, refreshDriveToken);
          return images.uploadFlashcardImage(drive, blob);
        }
      : null;
  const importCards = (incoming: FlashcardCard[]): void =>
    appendCards(
      incoming.map((card) => ({
        ...card,
        term: joinAnswerRows(expandAnswerRows(card.term, termLanguage)),
        definition: joinAnswerRows(
          expandAnswerRows(card.definition, definitionLanguage)
        ),
      }))
    );
  // A column is guessed at most once, and never after the teacher picks its language.
  const [settledLanguage, setSettledLanguage] = useState({
    term: false,
    definition: false,
  });
  const [swapCount, setSwapCount] = useState(0);
  const [pasteOpen, setPasteOpen] = useState(false);
  const descriptionId = useId();
  const termTexts = cards.map((card) => card.term).join('\n');
  const definitionTexts = cards.map((card) => card.definition).join('\n');
  const initialTerms = useMemo(
    () => set.cards.map((card) => card.term).join('\n'),
    [set.cards]
  );
  const initialDefinitions = useMemo(
    () => set.cards.map((card) => card.definition).join('\n'),
    [set.cards]
  );
  // A set saved with enough cards already had its languages chosen.
  const startedFilled = cleanFlashcards(set.cards).length >= DETECT_MIN_CARDS;
  const canDetect = !startedFilled && checkingCount === 0;
  const detectTerm =
    canDetect &&
    !settledLanguage.term &&
    termLanguage === DEFAULT_QUIZ_LANGUAGE &&
    termTexts !== initialTerms;
  const detectDefinition =
    canDetect &&
    !settledLanguage.definition &&
    definitionLanguage === DEFAULT_QUIZ_LANGUAGE &&
    definitionTexts !== initialDefinitions;
  useEffect(() => {
    if (!detectTerm) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void detectFlashcardLanguage(termTexts.split('\n')).then((tag) => {
        if (cancelled || !tag) return;
        setTermLanguage(tag);
        setSettledLanguage((p) => ({ ...p, term: true }));
      });
    }, DETECT_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [detectTerm, termTexts, setTermLanguage]);
  useEffect(() => {
    if (!detectDefinition) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void detectFlashcardLanguage(definitionTexts.split('\n')).then((tag) => {
        if (cancelled || !tag) return;
        setDefinitionLanguage(tag);
        setSettledLanguage((p) => ({ ...p, definition: true }));
      });
    }, DETECT_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [detectDefinition, definitionTexts, setDefinitionLanguage]);
  const persistedRef = useRef(false);
  const closingRef = useRef(false);
  // Set once Close starts, so the unmount flush doesn't write the set a second time.
  const finishingRef = useRef(false);
  const { showConfirm } = useDialog();

  const ai = useFlashcardAiDraft({
    onDrafted: (drafted, draftTitle) => {
      appendCards(drafted);
      if (draftTitle) {
        setTitle((current) =>
          current.trim() ? current : draftTitle.slice(0, 120)
        );
      }
    },
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const focusCard = (id: string): void => {
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-card-id="${id}"]`);
      row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      row
        ?.querySelector<HTMLTextAreaElement>('textarea')
        ?.focus({ preventScroll: true });
    });
  };

  const addCardAfter = (index: number): void => {
    const card = insertCardAfter(index);
    if (!card) return;
    focusCard(card.id);
  };

  const jumpToCard = (id: string): void => {
    focusCard(id);
  };

  const handleDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setCards((current) => {
      const from = current.findIndex((card) => card.id === active.id);
      const to = current.findIndex((card) => card.id === over.id);
      return from < 0 || to < 0 ? current : arrayMove(current, from, to);
    });
  };

  const draftToken = useMemo(
    () => [
      title,
      description,
      targets,
      termLanguage,
      definitionLanguage,
      cards,
      state.speakEdit,
    ],
    [
      title,
      description,
      targets,
      termLanguage,
      definitionLanguage,
      cards,
      state.speakEdit,
    ]
  );

  const incompleteNotice = flashcardSetIncompleteReason(
    { title, cards },
    { termOnly: true }
  );

  const hasContent = title.trim() !== '' || cleanFlashcards(cards).length > 0;

  // Persist only; Speak lookups wait for Close so typing never starts one.
  const persistDraft = async (): Promise<void> => {
    // A new set is only written once it has a title or a card.
    if (finishingRef.current || (isNew && !hasContent && !persistedRef.current))
      return;
    setError(null);
    await onPersist(composeSet(cleanFlashcards(cards)), { final: false });
    persistedRef.current = true;
  };

  // The shell has already flushed autosave; this runs the lookups and the last write.
  const finishAndClose = async (): Promise<void> => {
    if (closingRef.current) return;
    const cleaned = cleanFlashcards(cards);
    // An untouched set (even one missing Speak references) closes without a write.
    const prefilledNew = isNew && set.cards.length > 0 && hasContent;
    if (!persistedRef.current && !prefilledNew) {
      onClose();
      return;
    }
    closingRef.current = true;
    finishingRef.current = true;
    try {
      const looked = await lookupReferences(cleaned);
      await onPersist(composeSet(looked), { final: true });
      onClose();
      return;
    } catch (err) {
      console.error('Flashcard set final save failed.', err);
    } finally {
      closingRef.current = false;
    }
    const leave = await showConfirm(
      'Your latest changes could not be saved. Closing now will lose them.',
      {
        title: 'Close without saving?',
        variant: 'warning',
        confirmLabel: 'Close anyway',
        cancelLabel: 'Keep editing',
      }
    );
    if (leave) {
      onClose();
      return;
    }
    finishingRef.current = false;
    setError('Could not save your changes. Please try again.');
  };

  const statusLine =
    checkingCount > 0
      ? t('flashcards.speak.editor.checkingCards', { count: checkingCount })
      : voiceFill
        ? t('flashcards.speak.editor.finishingCards', { ...voiceFill })
        : null;

  const subtitle = (
    <span className="inline-flex items-center gap-2">
      <span>
        {cards.length} {cards.length === 1 ? 'card' : 'cards'}
      </span>
      {statusLine && (
        <span role="status" className="font-bold text-white">
          {statusLine}
        </span>
      )}
    </span>
  );

  const banner = (error ?? notice) && (
    <div
      role={error ? 'alert' : 'status'}
      className={`p-2.5 rounded-lg flex items-center gap-2 text-xs font-bold ${
        error
          ? 'bg-brand-red-lighter/40 border border-brand-red-primary/20 text-brand-red-dark'
          : 'bg-amber-50 border border-amber-200 text-amber-900'
      }`}
    >
      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden />
      {error ?? notice}
    </div>
  );

  const quietButton =
    'inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-slate-700 transition-colors hover:bg-slate-100 hover:text-brand-blue-primary disabled:opacity-50';

  const cardSources = (
    <div className="flex min-h-8 items-center gap-3">
      <SectionLabel
        as="span"
        size="xs"
        tracking="wider"
        block={false}
        className="shrink-0 w-36"
      >
        Cards
      </SectionLabel>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setPasteOpen(true)}
          className={quietButton}
          {...tourTypeAttr('flashcards.editor-paste', 'flashcards')}
        >
          <ClipboardPaste className="h-3.5 w-3.5" aria-hidden />
          Paste cards
        </button>
        {aiEnabled && (
          <button
            type="button"
            onClick={() => ai.setOpen(true)}
            className={quietButton}
            title="Generate cards with AI"
            {...tourTypeAttr('flashcards-editor.draft-ai', 'flashcards')}
          >
            <Wand2 className="h-3.5 w-3.5" aria-hidden />
            Draft with AI
          </button>
        )}
      </div>
    </div>
  );

  const cardsPane = (
    <div className="space-y-4">
      <div className="border-y border-slate-200 py-1">
        <div className="flex min-h-8 items-center gap-3">
          <label htmlFor={descriptionId} className="w-36 shrink-0">
            <SectionLabel as="span" size="xs" tracking="wider" space="none">
              Description
            </SectionLabel>
            <span className="block text-xs text-slate-400">Optional</span>
          </label>
          <input
            id={descriptionId}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={300}
            className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 hover:border-slate-200 focus:border-brand-blue-primary focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/20"
            placeholder="What this set covers"
            {...tourTypeAttr('flashcards.editor-description', 'flashcards')}
          />
        </div>
        <FlashcardSetTargetsField targets={targets} onChange={setTargets} />
        {cardSources}
      </div>
      {set.importedFrom && (
        <ImportAttributionLine
          attribution={set.importedFrom}
          className="text-xs text-slate-500"
        />
      )}
      {banner}
      {speakOn && (
        <SpeakReviewList
          cards={cards}
          onJump={jumpToCard}
          onConfirm={confirmSpeakCard}
        />
      )}
      <div>
        <div
          className="grid grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,1fr)_auto] items-center [@container(max-width:520px)]:grid-cols-[auto_auto_minmax(0,1fr)_auto]"
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: '0 min(4px, 1cqmin) min(6px, 1.5cqmin)',
          }}
        >
          <span
            aria-hidden
            className="invisible"
            style={{ padding: 'min(6px, 1.5cqmin)' }}
          >
            <GripVertical style={COLUMN_ICON} />
          </span>
          <span
            aria-hidden
            className="invisible min-w-[3ch] font-black tabular-nums"
            style={{
              fontSize:
                'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            0
          </span>
          <div className="contents [@container(max-width:520px)]:flex [@container(max-width:520px)]:min-w-0 [@container(max-width:520px)]:flex-col [@container(max-width:520px)]:gap-2">
            <div className="flex min-w-0 justify-center">
              <FlashcardLanguageField
                key={`term-${swapCount}`}
                label="Term language"
                heading="Term"
                value={termLanguage}
                onChange={(tag) => {
                  setSettledLanguage((p) => ({ ...p, term: true }));
                  setTermLanguage(tag);
                }}
                tourField="term"
              />
            </div>
            <div className="relative flex min-w-0 justify-center">
              <button
                type="button"
                onClick={() => {
                  swapSides();
                  setSwapCount((n) => n + 1);
                }}
                aria-label="Swap terms and definitions"
                title="Swap terms and definitions"
                {...tourTypeAttr('flashcards.swap-sides', 'flashcards')}
                className="touch-target-expand absolute top-1/2 left-0 rounded-lg text-slate-500 hover:bg-slate-200/60 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-rose-500/30 outline-hidden"
                style={{
                  padding: 'min(4px, 1cqmin)',
                  transform: 'translate(calc(-50% - min(4px, 1cqmin)), -50%)',
                }}
              >
                <ArrowLeftRight style={COLUMN_ICON} />
              </button>
              <FlashcardLanguageField
                key={`definition-${swapCount}`}
                label="Definition language"
                heading="Definition"
                value={definitionLanguage}
                onChange={(tag) => {
                  setSettledLanguage((p) => ({ ...p, definition: true }));
                  setDefinitionLanguage(tag);
                }}
                tourField="definition"
              />
            </div>
          </div>
          <span
            aria-hidden
            className="invisible"
            style={{ padding: 'min(6px, 1.5cqmin)' }}
          >
            <Trash2 style={COLUMN_ICON} />
          </span>
        </div>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={cards.map((card) => card.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {cards.map((card, index) => (
                <SortableCardRow
                  key={card.id}
                  card={card}
                  index={index}
                  isLast={index === cards.length - 1}
                  onChange={updateCard}
                  onRemove={removeCard}
                  onAddAfter={addCardAfter}
                  speak={speakRow}
                  termLanguage={termLanguage}
                  definitionLanguage={definitionLanguage}
                  uploadImage={uploadImage}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </div>
  );

  return (
    <EditorModalShell
      isOpen
      title={title}
      onTitleChange={setTitle}
      titlePlaceholder="Set title"
      tourScope="flashcards"
      subtitle={subtitle}
      isDirty={false}
      onSave={persistDraft}
      autosave={{ draftToken, resetKey: set.id, enabled: checkingCount === 0 }}
      incompleteNotice={hasContent ? incompleteNotice : null}
      onClose={() => void finishAndClose()}
      bodyClassName="p-0! overflow-hidden! relative flex flex-col"
      headerAccent={LIBRARY_HEADER_ACCENTS.flashcards}
      asPage={asPage}
    >
      <div
        className="min-h-0 flex-1 overflow-y-auto custom-scrollbar bg-slate-50 pb-6"
        // Edits made during the lookup would be overwritten by its result.
        inert={checkingCount > 0}
        style={{ containerType: 'inline-size' }}
      >
        <div className="mx-auto w-full max-w-4xl px-5 pt-4">{cardsPane}</div>
      </div>
      <FlashcardAiOverlay draft={ai} />
      {pasteOpen && (
        <PasteImportDrawer
          onClose={() => setPasteOpen(false)}
          onImport={importCards}
          termOnly
        />
      )}
    </EditorModalShell>
  );
};

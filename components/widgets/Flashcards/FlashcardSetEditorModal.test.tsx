import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SPEAK_G2P_VERSION } from '@/utils/pronunciation/g2pVersion';
import { AuthContext } from '@/context/AuthContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { FlashcardCardSpeak, FlashcardSet } from '@/types';
import { defaultFlashcardsSpeakAdminConfig } from '@/config/flashcardsSpeakAdmin';
import { FlashcardSetEditorModal } from './FlashcardSetEditorModal';
import {
  cleanFlashcards,
  flashcardSetIncompleteReason,
} from './useFlashcardEditorState';
import type { SpeakLookupCall } from './speak/lookupSpeakReferences';

const showConfirm = vi.hoisted(() =>
  vi.fn<(message: string) => Promise<boolean>>(() => Promise.resolve(true))
);
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm, showAlert: vi.fn() }),
}));

vi.mock('@/hooks/useFlashcardSets', () => ({
  readFlashcardsSpeakAdminConfig: vi.fn(() =>
    Promise.resolve(defaultFlashcardsSpeakAdminConfig())
  ),
}));

const ready = (term: string): FlashcardCardSpeak => ({
  term,
  refs: [
    { dialect: 'es-419', tokens: ['o', 'l', 'a'], stress: [0] },
    { dialect: 'es-ES', tokens: ['o', 'l', 'a'], stress: [0] },
  ],
  g2pVersion: SPEAK_G2P_VERSION,
  status: 'ready',
});

const baseSet = (overrides: Partial<FlashcardSet> = {}): FlashcardSet => ({
  id: 's1',
  title: 'Saludos',
  termLanguage: 'es',
  definitionLanguage: 'en-US',
  cards: [
    { id: 'c1', term: 'hola', definition: 'hello', speak: ready('hola') },
    { id: 'c2', term: 'adiós', definition: 'bye', speak: ready('adiós') },
  ],
  createdAt: 0,
  updatedAt: 1,
  ...overrides,
});

const auth = (speak: boolean) =>
  ({
    googleAccessToken: 'token',
    refreshGoogleToken: () => Promise.resolve('token'),
    canAccessFeature: (id: string) => speak && id === 'flashcards-speak',
  }) as unknown as AuthContextType;

const lookup = vi.fn<SpeakLookupCall>((input) =>
  Promise.resolve({
    g2pVersion: SPEAK_G2P_VERSION,
    cards: Object.fromEntries(
      input.terms.map((t) => [t.cardId, ready(t.term)])
    ),
  })
);

const renderModal = (opts: {
  set?: FlashcardSet;
  isNew?: boolean;
  speak?: boolean;
}) => {
  const onPersist = vi.fn<
    (set: FlashcardSet, o: { final: boolean }) => Promise<void>
  >(() => Promise.resolve());
  const onClose = vi.fn();
  render(
    <AuthContext.Provider value={auth(opts.speak ?? false)}>
      <FlashcardSetEditorModal
        set={opts.set ?? baseSet()}
        isNew={opts.isNew ?? false}
        aiEnabled={false}
        onPersist={onPersist}
        onClose={onClose}
        speakLookup={lookup}
      />
    </AuthContext.Provider>
  );
  return { onPersist, onClose };
};

const clickClose = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
};

afterEach(() => {
  vi.useRealTimers();
  lookup.mockClear();
  showConfirm.mockClear();
});

describe('FlashcardSetEditorModal', () => {
  it('opens Paste cards beside the cards, not under them', () => {
    renderModal({});
    fireEvent.click(screen.getByRole('button', { name: 'Paste cards' }));
    const cardsPane = document.querySelector('.min-w-0.pb-6.bg-slate-50');
    expect(cardsPane).toContainElement(screen.getByLabelText('Term 1'));
    const body = cardsPane?.closest('.flex.relative');
    expect(body).toHaveClass('overflow-hidden!');
    expect(body).not.toHaveClass('flex-col');
  });

  it('autosaves edits without a Speak lookup, then looks up and saves on Close', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { onPersist, onClose } = renderModal({ speak: true });
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.change(screen.getByLabelText('Term 1'), {
      target: { value: 'buenos días' },
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    await waitFor(() => expect(onPersist).toHaveBeenCalledTimes(1));
    expect(onPersist.mock.calls[0][1]).toEqual({ final: false });
    expect(onPersist.mock.calls[0][0].cards[0].term).toBe('buenos días');
    expect(onPersist.mock.calls[0][0].cards[0].speak).toBeUndefined();
    expect(lookup).not.toHaveBeenCalled();

    clickClose();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(lookup).toHaveBeenCalledTimes(1);
    const final = onPersist.mock.calls[onPersist.mock.calls.length - 1];
    expect(final[1]).toEqual({ final: true });
    expect(final[0].cards[0].speak?.term).toBe('buenos días');
  });

  it('keeps a shared set open when its title is blank', async () => {
    const { onPersist, onClose } = renderModal({
      set: baseSet({ publicShareId: 'share-1' }),
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(screen.getByDisplayValue('Saludos'), {
      target: { value: ' ' },
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    await waitFor(() => expect(onPersist).toHaveBeenCalledTimes(1));
    clickClose();
    await waitFor(() =>
      expect(screen.getByPlaceholderText('Set title')).toHaveFocus()
    );
    expect(
      screen.getByText('Not ready to use yet: Set title is required')
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onPersist).toHaveBeenCalledTimes(1);
    expect(showConfirm).not.toHaveBeenCalled();
  });

  it('says why an emptied shared set with a blank title stays open', async () => {
    const { onClose } = renderModal({
      set: baseSet({
        publicShareId: 'share-1',
        cards: [{ id: 'c1', term: '', definition: '' }],
      }),
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(screen.getByDisplayValue('Saludos'), {
      target: { value: ' ' },
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    clickClose();
    expect(await screen.findByText(/^Not ready to use yet: /)).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes an untouched set without writing it', async () => {
    const { onPersist, onClose } = renderModal({});
    clickClose();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onPersist).not.toHaveBeenCalled();
  });

  it('closes an untouched set with Speak on without a lookup or write', async () => {
    const set = baseSet({
      cards: [{ id: 'c1', term: 'gato', definition: 'cat' }],
    });
    const { onPersist, onClose } = renderModal({ set, speak: true });
    await act(async () => {
      await Promise.resolve();
    });
    clickClose();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(lookup).not.toHaveBeenCalled();
    expect(onPersist).not.toHaveBeenCalled();
  });

  it('asks before closing when the last write fails', async () => {
    const { onPersist, onClose } = renderModal({
      isNew: true,
      set: baseSet({ title: '', updatedAt: 0 }),
    });
    onPersist.mockRejectedValue(new Error('offline'));
    showConfirm.mockResolvedValueOnce(false);
    clickClose();
    await waitFor(() => expect(showConfirm).toHaveBeenCalledTimes(1));
    await screen.findByText('Could not save your changes. Please try again.');
    expect(onClose).not.toHaveBeenCalled();
    clickClose();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('never writes an untouched blank new set', async () => {
    const { onPersist, onClose } = renderModal({
      isNew: true,
      set: baseSet({ title: '', cards: [], updatedAt: 0 }),
    });
    clickClose();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onPersist).not.toHaveBeenCalled();
  });

  it('writes a prefilled new set (paste, import) on Close', async () => {
    const { onPersist, onClose } = renderModal({
      isNew: true,
      set: baseSet({ title: '', updatedAt: 0 }),
    });
    clickClose();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onPersist).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's1' }),
      { final: true }
    );
  });

  it('guesses a new column language from its words, unless the teacher picked one', async () => {
    const korean = ['하나', '둘', '셋', '넷', '다섯'];
    const set = baseSet({
      title: '',
      termLanguage: 'en-US',
      updatedAt: 0,
      cards: korean.map((term, i) => ({
        id: `k${i}`,
        term: i === 4 ? '' : term,
        definition: i === 4 ? '' : 'x',
      })),
    });
    renderModal({ isNew: true, set });
    const termLanguage = screen.getByLabelText('Term language');
    fireEvent.change(screen.getByLabelText('Term 5'), {
      target: { value: korean[4] },
    });
    await waitFor(() => expect(termLanguage).toHaveProperty('value', 'ko-KR'), {
      timeout: 2000,
    });
    fireEvent.change(termLanguage, { target: { value: 'fr-FR' } });
    fireEvent.change(screen.getByLabelText('Term 5'), {
      target: { value: '여섯' },
    });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(termLanguage).toHaveProperty('value', 'fr-FR');
  });

  it('leaves a saved set with five or more cards on its own language', async () => {
    const set = baseSet({
      termLanguage: 'en-US',
      cards: ['하나', '둘', '셋', '넷', '다섯'].map((term, i) => ({
        id: `k${i}`,
        term,
        definition: 'x',
      })),
    });
    renderModal({ set });
    fireEvent.change(screen.getByLabelText('Term 5'), {
      target: { value: '여섯' },
    });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(screen.getByLabelText('Term language')).toHaveProperty(
      'value',
      'en-US'
    );
  });

  it('adds the next card on Enter in Definition', () => {
    renderModal({});
    fireEvent.keyDown(screen.getByLabelText('Definition 1'), { key: 'Enter' });
    expect(screen.getAllByPlaceholderText('Term')).toHaveLength(3);
    expect(screen.getByLabelText('Term 2')).toHaveProperty('value', '');
  });

  it('adds a card on Tab only from the last filled Definition', () => {
    renderModal({});
    fireEvent.keyDown(screen.getByLabelText('Definition 1'), { key: 'Tab' });
    expect(screen.getAllByPlaceholderText('Term')).toHaveLength(2);
    fireEvent.keyDown(screen.getByLabelText('Definition 2'), {
      key: 'Tab',
      shiftKey: true,
    });
    expect(screen.getAllByPlaceholderText('Term')).toHaveLength(2);
    fireEvent.keyDown(screen.getByLabelText('Definition 2'), { key: 'Tab' });
    expect(screen.getAllByPlaceholderText('Term')).toHaveLength(3);
    fireEvent.keyDown(screen.getByLabelText('Definition 3'), { key: 'Tab' });
    expect(screen.getAllByPlaceholderText('Term')).toHaveLength(3);
  });

  it('inserts a card between rows or after the last one from the plus button', () => {
    renderModal({});
    fireEvent.click(screen.getByLabelText('Add card after card 2'));
    expect(screen.getAllByPlaceholderText('Term')).toHaveLength(3);
    fireEvent.click(screen.getByLabelText('Add card after card 1'));
    expect(screen.getByLabelText('Term 2')).toHaveProperty('value', '');
    expect(screen.getAllByPlaceholderText('Term')).toHaveLength(4);
  });

  it('spells slash shorthand out into accepted-answer rows on blur', () => {
    renderModal({});
    const term = screen.getByLabelText('Term 1');
    fireEvent.change(term, { target: { value: 'el/la doctor/a' } });
    expect(screen.queryByLabelText('Term 1, accepted answer B')).toBeNull();
    fireEvent.blur(term);
    expect(screen.getByLabelText('Term 1')).toHaveProperty(
      'value',
      'el doctor'
    );
    expect(screen.getByLabelText('Term 1, accepted answer B')).toHaveProperty(
      'value',
      'la doctora'
    );
    fireEvent.click(
      screen.getByLabelText('Remove accepted answer B from Term 1')
    );
    expect(screen.queryByLabelText('Term 1, accepted answer B')).toBeNull();
  });

  it('drops blank accepted-answer rows from the saved text', () => {
    const [card] = cleanFlashcards([
      { id: 'c', term: 'el doctor /  / la doctora / ', definition: ' / ' },
    ]);
    expect(card.term).toBe('el doctor / la doctora');
    expect(card.definition).toBe('');
  });

  it('splits saved slash shorthand into rows from the fork button', () => {
    renderModal({
      set: baseSet({
        termLanguage: 'es-ES',
        cards: [{ id: 'c1', term: 'el/la guía', definition: 'guide' }],
      }),
    });
    fireEvent.click(
      screen.getByLabelText('Add another accepted answer to Term 1')
    );
    expect(screen.getByLabelText('Term 1')).toHaveProperty('value', 'el guía');
    expect(screen.getByLabelText('Term 1, accepted answer B')).toHaveProperty(
      'value',
      'la guía'
    );
    expect(screen.queryByLabelText('Term 1, accepted answer C')).toBeNull();
  });

  it('shows a side picture as a small preview button, and swaps it with the text', () => {
    const url = 'https://lh3.googleusercontent.com/d/1AbCdEfGhIjKlMnOp';
    renderModal({
      set: baseSet({
        cards: [
          { id: 'c1', term: 'hola', definition: 'hello', termImageUrl: url },
        ],
      }),
    });
    expect(screen.queryByLabelText('Add image to Term 1')).toBeNull();
    expect(screen.getByLabelText('Add image to Definition 1')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Swap terms and definitions'));
    expect(screen.queryByLabelText('Preview image on Term 1')).toBeNull();
    fireEvent.click(screen.getByLabelText('Preview image on Definition 1'));
    expect(screen.getByAltText('Definition 1 image')).toHaveProperty(
      'src',
      url
    );
    fireEvent.click(screen.getByText('Remove image'));
    expect(screen.queryByLabelText('Preview image on Definition 1')).toBeNull();
    expect(screen.getByLabelText('Add image to Definition 1')).toBeTruthy();
  });

  it('keeps a card that has only a picture so the missing text is flagged', () => {
    const url = 'https://lh3.googleusercontent.com/d/1AbCdEfGhIjKlMnOp';
    const cleaned = cleanFlashcards([
      { id: 'c', term: '', definition: '', definitionImageUrl: url },
      {
        id: 'd',
        term: 'a',
        definition: 'b',
        termImageUrl: 'https://firebasestorage.googleapis.com/v0/b/x/o/a.png',
      },
    ]);
    expect(cleaned).toEqual([
      { id: 'c', term: '', definition: '', definitionImageUrl: url },
      { id: 'd', term: 'a', definition: 'b' },
    ]);
  });

  it('leaves text without blank rows as typed', () => {
    const [card] = cleanFlashcards([
      { id: 'c', term: ' a /  b ', definition: 'km/h' },
    ]);
    expect(card.term).toBe('a /  b');
    expect(card.definition).toBe('km/h');
  });

  it('swaps terms, definitions and languages, and swaps back on a second click', () => {
    renderModal({ set: baseSet({ termLanguage: 'it-IT' }) });
    fireEvent.click(screen.getByLabelText('Swap terms and definitions'));
    expect(screen.getByLabelText('Term 1')).toHaveProperty('value', 'hello');
    expect(screen.getByLabelText('Definition 1')).toHaveProperty(
      'value',
      'hola'
    );
    expect(screen.getByLabelText('Term language')).toHaveProperty(
      'value',
      'en-US'
    );
    fireEvent.click(screen.getByLabelText('Swap terms and definitions'));
    expect(screen.getByLabelText('Term 1')).toHaveProperty('value', 'hola');
    expect(screen.getByLabelText('Term language')).toHaveProperty(
      'value',
      'it-IT'
    );
  });

  it('ignores Enter while an IME composition is open', () => {
    renderModal({});
    fireEvent.keyDown(screen.getByLabelText('Definition 1'), {
      key: 'Enter',
      isComposing: true,
    });
    expect(screen.getAllByPlaceholderText('Term')).toHaveLength(2);
  });
});

describe('FlashcardSetEditorModal Speak', () => {
  const settle = () =>
    act(async () => {
      await Promise.resolve();
    });
  const lastPersisted = (
    onPersist: ReturnType<typeof renderModal>['onPersist']
  ) => onPersist.mock.calls[onPersist.mock.calls.length - 1][0];
  const ipaLabel = 'Pronunciation (IPA), Latin American Spanish';
  const openIpa = () =>
    fireEvent.click(
      screen.getAllByRole('button', { name: /^Advanced\s*1$/ })[0]
    );

  it('looks up only new and changed terms on Close', async () => {
    const { onPersist, onClose } = renderModal({ speak: true });
    await settle();
    fireEvent.change(screen.getByLabelText('Term 2'), {
      target: { value: 'gracias' },
    });
    clickClose();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup.mock.calls[0][0].terms).toEqual([
      { cardId: 'c2', term: 'gracias' },
    ]);
    const saved = lastPersisted(onPersist);
    expect(saved.cards[0].speak).toEqual(ready('hola'));
    expect(saved.cards[1].speak?.term).toBe('gracias');
  });

  it('lists flagged cards and confirms them', async () => {
    const set = baseSet();
    set.cards[1].speak = {
      ...ready('adiós'),
      status: 'needs-review',
      reasons: ['stress-disagree'],
    };
    const { onPersist, onClose } = renderModal({ set, speak: true });
    expect(await screen.findByText('1 card to check')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /^Looks right/ })[0]);
    expect(screen.queryByText('1 card to check')).toBeNull();
    clickClose();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(lastPersisted(onPersist).cards[1].speak?.confirmedAt).toEqual(
      expect.any(Number)
    );
  });

  it('drops typed IPA once the term changes', async () => {
    const { onClose } = renderModal({ speak: true });
    await settle();
    openIpa();
    fireEvent.change(screen.getByLabelText(ipaLabel), {
      target: { value: 'ˈola' },
    });
    fireEvent.change(screen.getByLabelText('Term 1'), {
      target: { value: 'perro' },
    });
    clickClose();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(lookup.mock.calls[0][0].terms).toEqual([
      { cardId: 'c1', term: 'perro' },
    ]);
  });
});

describe('flashcardSetIncompleteReason', () => {
  const card = (term: string, definition: string) => ({
    id: term + definition,
    term,
    definition,
  });
  it('names the first problem', () => {
    expect(flashcardSetIncompleteReason({ title: ' ', cards: [] })).toBe(
      'Set title is required'
    );
    expect(
      flashcardSetIncompleteReason({ title: 'A', cards: [card('', '')] })
    ).toBe('Add at least one card');
    expect(
      flashcardSetIncompleteReason({
        title: 'A',
        cards: [card('a', 'b'), card('', ''), card('c', '')],
      })
    ).toBe('Card 2: definition is required');
    expect(
      flashcardSetIncompleteReason({ title: 'A', cards: [card('', 'b')] })
    ).toBe('Card 1: term is required');
    expect(
      flashcardSetIncompleteReason({ title: 'A', cards: [card('a', 'b')] })
    ).toBeNull();
  });
  it('accepts a term with no definition when term-only cards are on', () => {
    const cards = [card('said', ''), card('was', '')];
    expect(
      flashcardSetIncompleteReason({ title: 'A', cards }, { termOnly: true })
    ).toBeNull();
    expect(
      flashcardSetIncompleteReason(
        { title: 'A', cards: [card('', 'b')] },
        { termOnly: true }
      )
    ).toBe('Card 1: term is required');
  });
});

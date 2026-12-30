import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FlashcardCard,
  FlashcardModeSettings,
  FlashcardSet,
} from '@/types';
import { LocalFlashcardAdapter, MemoryFlashcardAdapter } from './adapters';
import { FlashcardPlayer } from './FlashcardPlayer';
import { FlashcardShareModal } from './FlashcardShareModal';
import { TestMode } from './TestMode';
import { WriteMode } from './WriteMode';

const cards: FlashcardCard[] = [
  { id: 'one', term: 'uno', definition: 'one' },
  { id: 'two', term: 'dos', definition: 'two' },
  { id: 'three', term: 'tres', definition: 'three' },
  { id: 'four', term: 'cuatro', definition: 'four' },
];

describe('FlashcardPlayer', () => {
  beforeEach(() => localStorage.clear());

  it('flips, records, and advances a flashcard', async () => {
    const user = userEvent.setup();
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('player-flip')}
      />
    );

    const card = screen.getByRole('button', {
      name: 'Term: uno. Showing prompt. Flip to answer.',
    });
    await user.click(card);
    expect(
      screen.getByRole('button', {
        name: 'Definition: one. Showing answer. Flip to prompt.',
      })
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.getByText('2/4')).toBeTruthy();
  });

  it('uses the shared mode picker for Write and Test', async () => {
    const user = userEvent.setup();
    const adapter = new LocalFlashcardAdapter('player-modes');
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={adapter}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Write' }));
    const answer = screen.getByPlaceholderText('Type your answer');
    await user.type(answer, 'one');
    const form = answer.closest('form');
    expect(form).not.toBeNull();
    if (form) fireEvent.submit(form);
    expect(adapter.load().cards['one']?.s).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Test' }));
    expect(
      screen.getByRole('navigation', { name: 'Test questions' })
    ).toBeTruthy();
    expect(screen.getByText('1. Multiple choice')).toBeTruthy();
  });

  it('shows term-only cards without a flip and hides Write and Test', async () => {
    const user = userEvent.setup();
    render(
      <FlashcardPlayer
        cards={[
          { id: 'said', term: 'said', definition: '' },
          { id: 'was', term: 'was', definition: '' },
        ]}
        termLanguage="en-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('player-term-only')}
        initialSettings={{ showFirst: 'definition' }}
      />
    );

    const card = screen.getByRole('button', { name: 'Term: said' });
    await user.click(card);
    expect(card.getAttribute('aria-pressed')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Write' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Test' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.getByText('2/2')).toBeTruthy();
  });

  it('keeps keyboard shortcuts working after clicking a card control', async () => {
    const user = userEvent.setup();
    const adapter = new LocalFlashcardAdapter('player-keys');
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={adapter}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await user.keyboard('{ArrowUp}');
    expect(screen.getByText('3/4')).toBeTruthy();
    expect(adapter.load().cards['two']?.s).toBe(1);
  });

  it('hides mastery progress in Present', () => {
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new MemoryFlashcardAdapter()}
        allowedModes={['flashcards']}
        theme="present"
      />
    );
    expect(screen.queryByText('Round 1')).toBeNull();
    expect(screen.queryByText('0/4 mastered')).toBeNull();
  });

  it('shows the exact spelling before moving on from an accepted answer', async () => {
    const user = userEvent.setup();
    const adapter = new LocalFlashcardAdapter('player-accepted');
    render(
      <FlashcardPlayer
        cards={[{ id: 'eleve', term: 'student', definition: 'élève' }]}
        termLanguage="en-US"
        definitionLanguage="fr-FR"
        adapter={adapter}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Write' }));
    const answer = screen.getByPlaceholderText('Type your answer');
    await user.type(answer, 'eleve');
    const form = answer.closest('form');
    if (form) fireEvent.submit(form);
    expect(screen.getByText('Accepted')).toBeTruthy();
    expect(adapter.load().cards['eleve']).toBeUndefined();

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(adapter.load().cards['eleve']?.s).toBe(1);
  });

  it('inserts a capital from the character bar when Shift is held', async () => {
    const user = userEvent.setup();
    render(
      <FlashcardPlayer
        cards={[{ id: 'eleve', term: 'student', definition: 'élève' }]}
        termLanguage="en-US"
        definitionLanguage="fr-FR"
        adapter={new LocalFlashcardAdapter('player-shift')}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Write' }));
    fireEvent.click(screen.getByRole('button', { name: 'Insert é' }), {
      shiftKey: true,
    });
    expect(screen.getByPlaceholderText('Type your answer')).toHaveProperty(
      'value',
      'É'
    );
  });

  it('shows answer characters even when the set language is English', async () => {
    const user = userEvent.setup();
    render(
      <FlashcardPlayer
        cards={[{ id: 'nino', term: 'boy', definition: 'niño' }]}
        termLanguage="en-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('player-detected')}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Write' }));
    expect(screen.getByRole('button', { name: 'Insert ñ' })).toBeTruthy();
  });
});

const lockedSettings = (
  overrides: Partial<FlashcardModeSettings> = {}
): FlashcardModeSettings => ({
  showFirst: 'term',
  shuffle: false,
  favoritesOnly: false,
  hideMastered: false,
  strict: false,
  testTypes: ['mc', 'fib'],
  testCount: 'all',
  ...overrides,
});

describe('FlashcardPlayer self-study test drafts', () => {
  beforeEach(() => localStorage.clear());

  const renderTestPlayer = (id: string) =>
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter(id)}
        initialSettings={{ testTypes: ['fib'], testCount: 'all' }}
      />
    );
  const fibInput = (term: string) =>
    screen
      .getByRole('heading', { name: term })
      .closest('section')
      ?.querySelector('input') as HTMLInputElement;

  it('keeps test answers across a mode switch', async () => {
    const user = userEvent.setup();
    renderTestPlayer('draft-mode');
    await user.click(screen.getByRole('button', { name: 'Test' }));
    await user.type(fibInput('uno'), 'one');
    await user.click(screen.getByRole('button', { name: 'Flashcards' }));
    await user.click(screen.getByRole('button', { name: 'Test' }));
    expect(fibInput('uno').value).toBe('one');
  });

  it('keeps test answers across a setting change that remounts the test', async () => {
    const user = userEvent.setup();
    renderTestPlayer('draft-setting');
    await user.click(screen.getByRole('button', { name: 'Test' }));
    await user.type(fibInput('uno'), 'one');
    await user.click(screen.getByRole('button', { name: 'Study settings' }));
    await user.click(screen.getByLabelText(/Strict mode/));
    expect(fibInput('uno').value).toBe('one');
  });

  it('drops test answers when the side shown first changes', async () => {
    const user = userEvent.setup();
    renderTestPlayer('draft-side');
    await user.click(screen.getByRole('button', { name: 'Test' }));
    await user.type(fibInput('uno'), 'one');
    await user.click(screen.getByRole('button', { name: 'Study settings' }));
    await user.click(screen.getByRole('button', { name: 'Definition' }));
    expect(
      (document.querySelector('section input') as HTMLInputElement).value
    ).toBe('');
  });

  it('starts a fresh test after one was submitted', async () => {
    const user = userEvent.setup();
    renderTestPlayer('draft-submit');
    await user.click(screen.getByRole('button', { name: 'Test' }));
    for (const card of cards) {
      await user.type(fibInput(card.term), card.definition);
    }
    await user.click(screen.getByRole('button', { name: 'Submit test' }));
    expect(screen.getByText('Test complete')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Flashcards' }));
    await user.click(screen.getByRole('button', { name: 'Test' }));
    expect(screen.queryByText('Test complete')).toBeNull();
    expect(fibInput('uno').value).toBe('');
  });
});

describe('FlashcardPlayer Flashcards mode', () => {
  beforeEach(() => localStorage.clear());

  it('stops at the last card when marks are on', async () => {
    const user = userEvent.setup();
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('end-stop')}
      />
    );
    const next = screen.getByRole('button', { name: 'Next card' });
    for (let i = 0; i < 3; i += 1) await user.click(next);
    expect(screen.getByText('4/4')).toBeTruthy();
    expect(next).toHaveProperty('disabled', true);
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText('4/4')).toBeTruthy();
  });

  it('scrolls a long answer instead of clipping it', () => {
    const { container } = render(
      <FlashcardPlayer
        cards={[{ id: 'long', term: 'story', definition: 'word '.repeat(120) }]}
        termLanguage="en-US"
        definitionLanguage="en-US"
        adapter={new MemoryFlashcardAdapter()}
        allowedModes={['flashcards']}
      />
    );
    const faces = container.querySelectorAll('.backface-hidden');
    expect(faces).toHaveLength(2);
    faces.forEach((face) =>
      expect(face.className).toContain('overflow-y-auto')
    );
  });
});

describe('FlashcardPlayer Check assignments', () => {
  beforeEach(() => localStorage.clear());

  const submitWrite = (value: string) => {
    const answer = screen.getByPlaceholderText('Type your answer');
    fireEvent.change(answer, { target: { value } });
    const form = answer.closest('form');
    if (!form) throw new Error('missing form');
    fireEvent.submit(form);
  };

  it('re-queues Write misses and submits first tries with flags', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onCheckWrite = vi.fn();
    render(
      <FlashcardPlayer
        cards={cards.slice(0, 2)}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('check-write')}
        lockedSettings={lockedSettings({ strict: true })}
        check={{
          mode: 'write',
          submitting: false,
          onCheckWrite,
          onSubmit,
        }}
      />
    );

    expect(screen.queryByRole('button', { name: 'Test' })).toBeNull();
    submitWrite('won');
    expect(onCheckWrite).toHaveBeenCalledWith(
      'one',
      expect.objectContaining({ response: 'won', attempts: 1, done: false })
    );
    await user.click(
      screen.getByRole('button', { name: 'I think this is right' })
    );
    expect(screen.getByText('Flagged for your teacher')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I was right' })).toBeNull();
    const retype = screen.getByLabelText('Retype the correct answer');
    fireEvent.change(retype, { target: { value: 'one' } });
    const retypeForm = retype.closest('form');
    if (retypeForm) fireEvent.submit(retypeForm);

    submitWrite('two');
    expect(screen.getByText('Term · 3/3')).toBeTruthy();
    submitWrite('one');

    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({
      answerLog: [
        { cardId: 'one', response: 'won', attempts: 2 },
        { cardId: 'two', response: 'two', attempts: 1 },
      ],
      flags: [{ cardId: 'one', response: 'won' }],
    });
    expect(onCheckWrite).toHaveBeenLastCalledWith('one', {
      response: 'won',
      attempts: 2,
      done: true,
      flagged: true,
    });
  });

  it('resumes a Write check from the saved log', () => {
    render(
      <FlashcardPlayer
        cards={cards.slice(0, 2)}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('check-resume')}
        lockedSettings={lockedSettings()}
        check={{
          mode: 'write',
          submitting: false,
          initialCheckLog: {
            one: { response: 'one', attempts: 1, done: true },
          },
          onSubmit: vi.fn(),
        }}
      />
    );
    expect(screen.getByRole('heading', { name: 'dos' })).toBeTruthy();
    expect(screen.getByText('Term · 1/1')).toBeTruthy();
  });

  it('unlocks Flashcards submit once every card meets the threshold and locks settings', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const progress = Object.fromEntries(
      cards.map((card) => [card.id, { s: 2 as const, due: 3, c: 2, w: 0 }])
    );
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={
          new LocalFlashcardAdapter('check-flashcards', {
            cards: progress,
            starred: [],
            round: 3,
          })
        }
        lockedSettings={lockedSettings()}
        check={{
          mode: 'flashcards',
          masteryThreshold: 2,
          submitting: false,
          onSubmit,
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Study settings' }));
    expect(
      screen.getByText('Your teacher set these options for this check.')
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Definition' })).toHaveProperty(
      'disabled',
      true
    );
    expect(screen.queryByRole('button', { name: 'Favorites only' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({ answerLog: [], flags: [] });
  });

  it('starts a study resource on the teacher settings and locks them', async () => {
    const user = userEvent.setup();
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('study-locked')}
        studySettings={{
          showFirst: 'definition',
          shuffle: false,
          strict: true,
          testTypes: ['fib'],
          locked: true,
        }}
      />
    );
    expect(
      screen.getByRole('button', { name: /^Definition: one\. Showing prompt/ })
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Study settings' }));
    expect(screen.getByText('Your teacher set these options.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Term' })).toHaveProperty(
      'disabled',
      true
    );
    expect(
      screen.getByRole('button', { name: 'Favorites only' })
    ).toHaveProperty('disabled', false);
  });

  it('lets students change unlocked study settings', async () => {
    const user = userEvent.setup();
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('study-open')}
        studySettings={{
          showFirst: 'definition',
          shuffle: false,
          strict: false,
          testTypes: ['mc', 'fib'],
          locked: false,
        }}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Study settings' }));
    expect(screen.queryByText('Your teacher set these options.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Term' }));
    expect(
      screen.getByRole('button', { name: /^Term: uno\. Showing prompt/ })
    ).toBeTruthy();
  });

  it('sends Test answers to the server instead of reviewing them locally', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('check-test')}
        lockedSettings={lockedSettings({ testTypes: ['mc'], testCount: 'all' })}
        check={{ mode: 'test', submitting: false, onSubmit }}
      />
    );

    for (const card of cards) {
      const section = screen
        .getByRole('heading', { name: card.term })
        .closest('section');
      const option = Array.from(section?.querySelectorAll('button') ?? []).find(
        (button) => button.textContent === card.definition
      );
      if (!option) throw new Error('missing option');
      await user.click(option);
    }
    await user.click(screen.getByRole('button', { name: 'Submit test' }));

    expect(screen.queryByText('Test complete')).toBeNull();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [{ answerLog }] = onSubmit.mock.calls[0] as [
      { answerLog: Array<{ cardId: string; type: string; response: string }> },
    ];
    expect(answerLog).toHaveLength(4);
    expect(answerLog).toEqual(
      expect.arrayContaining([{ cardId: 'one', type: 'mc', response: 'one' }])
    );
  });

  it('saves Test answers as they are given and restores them on reload', async () => {
    const user = userEvent.setup();
    const onCheckWrite = vi.fn();
    const onSubmit = vi.fn();
    const testCheck = (
      initialCheckLog?: Record<
        string,
        { response: string; attempts: number; done: boolean }
      >
    ) => (
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('check-test-save')}
        lockedSettings={lockedSettings({
          testTypes: ['fib'],
          testCount: 'all',
        })}
        seed="student-seed"
        check={{
          mode: 'test',
          submitting: false,
          initialCheckLog,
          onCheckWrite,
          onSubmit,
        }}
      />
    );
    const { unmount } = render(testCheck());
    const input = (term: string) =>
      screen
        .getByRole('heading', { name: term })
        .closest('section')
        ?.querySelector('input') as HTMLInputElement;
    await user.type(input('uno'), 'one');
    expect(onCheckWrite).toHaveBeenLastCalledWith('one', {
      response: 'one',
      attempts: 0,
      done: false,
    });
    unmount();

    render(testCheck({ one: { response: 'one', attempts: 0, done: false } }));
    expect(input('uno').value).toBe('one');
    expect(input('dos').value).toBe('');
  });
});

describe('TestMode', () => {
  it('grades multiple choice exactly, not with typo tolerance', async () => {
    const user = userEvent.setup();
    const onRecordBatch = vi.fn();
    const deck: FlashcardCard[] = [
      { id: 'house', term: 'house', definition: 'casa' },
      { id: 'thing', term: 'thing', definition: 'cosa' },
      { id: 'dog', term: 'dog', definition: 'perro' },
      { id: 'cat', term: 'cat', definition: 'gato' },
    ];
    render(
      <TestMode
        cards={deck}
        round={1}
        showFirst="term"
        termLanguage="en-US"
        definitionLanguage="es-US"
        strict={false}
        testTypes={['mc']}
        testCount="all"
        dark={false}
        onRecordBatch={onRecordBatch}
      />
    );

    for (const card of deck) {
      const section = screen
        .getByRole('heading', { name: card.term })
        .closest('section');
      if (!section) throw new Error('missing question');
      const pick = card.id === 'house' ? 'cosa' : card.definition;
      const option = Array.from(section.querySelectorAll('button')).find(
        (button) => button.textContent === pick
      );
      if (!option) throw new Error('missing option');
      await user.click(option);
    }
    await user.click(screen.getByRole('button', { name: 'Submit test' }));

    expect(screen.getByText('3/4')).toBeTruthy();
    expect(onRecordBatch).toHaveBeenCalledWith(
      expect.arrayContaining([{ cardId: 'house', correct: false }])
    );
  });
});

describe('FlashcardShareModal', () => {
  it('mints a new link after the current one is turned off', async () => {
    const user = userEvent.setup();
    const set: FlashcardSet = {
      id: 'set-1',
      title: 'Spanish',
      termLanguage: 'es-US',
      definitionLanguage: 'en-US',
      cards,
      publicShareId: 'old-share',
      createdAt: 1,
      updatedAt: 1,
    };
    const onPublish = vi.fn(() => Promise.resolve('new-share'));
    render(
      <FlashcardShareModal
        isOpen
        set={set}
        onClose={vi.fn()}
        onPublish={onPublish}
        onRevoke={() => Promise.resolve()}
        onNotice={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    await user.click(
      await screen.findByRole('button', { name: 'Create public link' })
    );
    expect(onPublish).toHaveBeenCalledWith(
      expect.objectContaining({ publicShareId: null })
    );
  });
});

describe('WriteMode retype', () => {
  it('keeps the accent letters under the retype box', async () => {
    const user = userEvent.setup();
    const onRecord = vi.fn();
    render(
      <WriteMode
        cards={[{ id: 'year', term: 'año', definition: 'year' }]}
        round={1}
        showFirst="definition"
        termLanguage="es-US"
        definitionLanguage="en-US"
        strict
        starred={[]}
        showMarks={false}
        dark={false}
        onRecord={onRecord}
        onStar={vi.fn()}
        onNextRound={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: 'Insert ñ' })).toBeTruthy();
    const answer = screen.getByPlaceholderText('Type your answer');
    fireEvent.change(answer, { target: { value: 'ano' } });
    const form = answer.closest('form');
    if (!form) throw new Error('missing form');
    fireEvent.submit(form);

    const retype = screen.getByLabelText('Retype the correct answer');
    await user.type(retype, 'a');
    await user.click(screen.getByRole('button', { name: 'Insert ñ' }));
    await user.type(retype, 'o');
    expect((retype as HTMLInputElement).value).toBe('año');
    const retypeForm = retype.closest('form');
    if (!retypeForm) throw new Error('missing retype form');
    fireEvent.submit(retypeForm);
    expect(onRecord).toHaveBeenCalledWith('year', false);
  });
});

describe('WriteMode wrong answer', () => {
  it('ties the retype box to the correct answer for screen readers', () => {
    render(
      <WriteMode
        cards={[{ id: 'year', term: 'año', definition: 'year' }]}
        round={1}
        showFirst="definition"
        termLanguage="es-US"
        definitionLanguage="en-US"
        strict
        starred={[]}
        showMarks={false}
        dark={false}
        onRecord={vi.fn()}
        onStar={vi.fn()}
        onNextRound={vi.fn()}
      />
    );
    const answer = screen.getByPlaceholderText('Type your answer');
    fireEvent.change(answer, { target: { value: 'ano' } });
    const form = answer.closest('form');
    if (!form) throw new Error('missing form');
    fireEvent.submit(form);

    const retype = screen.getByLabelText('Retype the correct answer');
    const id = retype.getAttribute('aria-describedby');
    expect(id).toBeTruthy();
    expect(document.getElementById(id ?? '')?.textContent).toContain('año');
    expect(screen.getByRole('status')).toBeTruthy();
  });
});

describe('FlashcardPlayer mastery bar', () => {
  it('is a named progress bar', () => {
    render(
      <FlashcardPlayer
        cards={cards}
        termLanguage="es-US"
        definitionLanguage="en-US"
        adapter={new LocalFlashcardAdapter('player-bar')}
      />
    );
    const bar = screen.getByRole('progressbar', {
      name: '0 of 4 cards mastered',
    });
    expect(bar.getAttribute('aria-valuenow')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('4');
  });
});

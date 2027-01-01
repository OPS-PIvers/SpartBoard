import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ImportScreenHost } from '@/components/import/ImportScreenHost';
import {
  cancelImportHandoff,
  closeImportScreen,
  completeImportHandoff,
  openImportScreen,
  resetImportHandoffsForTest,
} from '@/components/import/importHandoff';
import {
  IMPORT_INBOX_EVENT,
  type ImportInboxItem,
} from '@/functions/src/shared/import/contract';

const auth = vi.hoisted(() => ({
  ensureGoogleScope: vi.fn(() => Promise.resolve<string | null>('tok')),
  formsOn: true,
  off: new Set<string>(),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'u1' },
    canAccessWidget: () => true,
    canAccessFeature: (f: string) =>
      f === 'import-google-forms' ? auth.formsOn : !auth.off.has(f),
    ensureGoogleScope: auth.ensureGoogleScope,
  }),
}));
const forms = vi.hoisted(() => ({ fetchGoogleForm: vi.fn() }));
vi.mock('@/utils/import/googleForms', async (original) => ({
  ...(await original<typeof import('@/utils/import/googleForms')>()),
  fetchGoogleForm: forms.fetchGoogleForm,
}));
const dashboard = vi.hoisted(() => ({
  widgets: [] as { id: string; type: string; config: object }[],
  addWidget: vi.fn(),
  removeWidget: vi.fn(),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    activeDashboard: { widgets: dashboard.widgets },
    addWidget: dashboard.addWidget,
    removeWidget: dashboard.removeWidget,
    updateWidget: vi.fn(),
    addToast: vi.fn(),
    isActiveBoardReadOnly: false,
  }),
}));
const inboxItems: ImportInboxItem[] = [];
const inboxRemove = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@/hooks/useImportInbox', () => ({
  useImportInbox: () => ({ items: inboxItems, remove: inboxRemove }),
}));
const readDroppedPage = vi.hoisted(() => vi.fn());
vi.mock('@/components/import/fetchImportPage', () => ({ readDroppedPage }));
vi.mock('@/hooks/useQuizDocumentImportGate', () => ({
  useQuizDocumentImportGate: () => true,
}));
vi.mock('@/hooks/useImportConversionSettings', async () => {
  const { normalizeImportConversionSettings } =
    await import('@/config/importConversion');
  return {
    useImportConversionSettings: () => normalizeImportConversionSettings({}),
    useImportConversionSettingsState: () => ({
      settings: normalizeImportConversionSettings({}),
      loaded: true,
    }),
  };
});

vi.mock('@/hooks/useViewAsOutward', () => ({
  useViewAsOutward: () => ({ active: false, locked: false }),
}));

describe('ImportScreenHost', () => {
  afterEach(() => {
    inboxItems.length = 0;
    auth.off.clear();
    auth.formsOn = true;
    dashboard.widgets.length = 0;
    dashboard.addWidget.mockClear();
    dashboard.removeWidget.mockClear();
    act(() => resetImportHandoffsForTest());
  });

  const renderHost = () =>
    render(
      <ImportScreenHost
        placeAt={() => ({ x: 0, y: 0 })}
        placePdf={vi.fn()}
        placeNotebook={vi.fn()}
      />
    );

  it('shows a corner notice for waiting pages that opens Import, and discards them', () => {
    inboxItems.push({
      id: 's1',
      url: 'https://example.org/a',
      title: 'Cells',
      platform: 'generic',
      selectionOnly: false,
      receivedAt: 1,
      images: [],
      blocks: [],
    });
    const { unmount } = renderHost();
    expect(
      screen.getByText('1 page sent from your browser')
    ).toBeInTheDocument();
    inboxRemove.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByText('1 page sent from your browser')).toBeNull();
    expect(inboxRemove).toHaveBeenCalledWith('s1');
    act(() => openImportScreen());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => closeImportScreen());
    expect(screen.queryByText('1 page sent from your browser')).toBeNull();
    unmount();
    renderHost();
    fireEvent.click(screen.getByRole('button', { name: 'Add to board' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText('1 page sent from your browser')).toBeNull();
  });

  it('shows a discarded page again when the same page is sent again', () => {
    const page: ImportInboxItem = {
      id: 's1',
      url: 'https://example.org/a',
      title: 'Cells',
      platform: 'generic',
      selectionOnly: false,
      receivedAt: 1,
      images: [],
      blocks: [],
    };
    inboxItems.push(page);
    const host = () => (
      <ImportScreenHost
        placeAt={() => ({ x: 0, y: 0 })}
        placePdf={vi.fn()}
        placeNotebook={vi.fn()}
      />
    );
    const { rerender } = render(host());
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    inboxItems.length = 0;
    rerender(host());
    inboxItems.push(page);
    rerender(host());
    expect(
      screen.getByText('1 page sent from your browser')
    ).toBeInTheDocument();
  });

  it('opens Import when the extension fires the inbox event, and cancels it', () => {
    render(
      <ImportScreenHost
        placeAt={() => ({ x: 0, y: 0 })}
        placePdf={vi.fn()}
        placeNotebook={vi.fn()}
      />
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    const event = new CustomEvent(IMPORT_INBOX_EVENT, { cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  const sentForm = (formId?: string): ImportInboxItem => ({
    id: 'gf',
    url: 'https://docs.google.com/forms/d/e/1FAIpQLSabc/viewform',
    title: 'Cells',
    platform: 'google-forms',
    selectionOnly: false,
    blocks: [{ type: 'paragraph', text: '1. Which part makes energy?' }],
    images: [],
    receivedAt: 1,
    form: {
      ...(formId ? { formId } : {}),
      items: [
        {
          kind: 'choice',
          text: 'Which part makes energy?',
          options: [{ text: 'Nucleus' }, { text: 'Mitochondria' }],
        },
        { kind: 'short', text: 'Your name' },
      ],
    },
  });

  it('puts a sent Google Form on the board as a poll and removes the Send', async () => {
    inboxItems.push(sentForm());
    renderHost();
    act(() => openImportScreen());
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Poll' }));
      await Promise.resolve();
    });
    expect(auth.ensureGoogleScope).not.toHaveBeenCalled();
    expect(dashboard.addWidget).toHaveBeenCalledWith(
      'poll',
      expect.objectContaining({
        config: expect.objectContaining({
          questions: [
            expect.objectContaining({
              question: 'Which part makes energy?',
              kind: 'choice',
            }),
            expect.objectContaining({ question: 'Your name', kind: 'words' }),
          ],
        }) as unknown,
      })
    );
    expect(inboxRemove).toHaveBeenCalledWith('gf');
  });

  it('reads a form sent from its editor through the Forms API before the quiz review', async () => {
    const formId = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
    inboxItems.push(sentForm(formId));
    forms.fetchGoogleForm.mockResolvedValue({
      title: 'Cells (API)',
      form: {
        formId,
        items: [
          {
            kind: 'choice',
            text: 'Which part makes energy?',
            options: [{ text: 'Nucleus' }, { text: 'Mitochondria' }],
            correct: ['Mitochondria'],
          },
        ],
      },
    });
    renderHost();
    act(() => openImportScreen());
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Quiz' }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(auth.ensureGoogleScope).toHaveBeenCalledWith(
      'https://www.googleapis.com/auth/forms.body.readonly',
      { interactive: true }
    );
    expect(forms.fetchGoogleForm).toHaveBeenCalledWith(formId, 'tok');
    expect(dashboard.addWidget).toHaveBeenCalledWith(
      'quiz',
      expect.objectContaining({ id: expect.any(String) as unknown })
    );
  });

  it('offers no Poll for a form without the Google Forms flag', () => {
    auth.formsOn = false;
    inboxItems.push(sentForm());
    renderHost();
    act(() => openImportScreen());
    expect(screen.queryByRole('button', { name: 'Poll' })).toBeNull();
  });

  it.each(['import-notebook', 'import-guided-learning'])(
    'leaves that choice out of a deck with %s off',
    (flag) => {
      const name = flag === 'import-notebook' ? 'Notebook' : 'Guided Learning';
      const deck = { file: new File(['x'], 'deck.pptx') };
      auth.off.add(flag).add('import-straight-to-board');
      renderHost();
      act(() => openImportScreen({ source: deck }));
      expect(screen.queryByRole('button', { name })).toBeNull();
      const other = name === 'Notebook' ? 'Guided Learning' : 'Notebook';
      expect(screen.getByRole('button', { name: other })).toBeTruthy();
    }
  );

  it('sends slides to a new Notebook when the one on the board has a notebook open', () => {
    dashboard.widgets.push({
      id: 'nb1',
      type: 'smartNotebook',
      config: { activeNotebookId: 'open-one' },
    });
    renderHost();
    act(() =>
      openImportScreen({
        source: { file: new File(['x'], 'deck.pptx') },
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Notebook' }));
    expect(dashboard.addWidget).toHaveBeenCalledWith(
      'smartNotebook',
      expect.objectContaining({ id: expect.any(String) as unknown })
    );
  });

  const reviewCards = () => {
    auth.off.add('import-straight-to-board');
    renderHost();
    act(() => openImportScreen({ source: { text: 'cell\tunit of life' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Flashcards' }));
  };
  const addedId = () =>
    (dashboard.addWidget.mock.calls[0]?.[1] as { id: string }).id;

  it('takes back the widget it added when the import is cancelled', () => {
    reviewCards();
    act(() => cancelImportHandoff(addedId()));
    expect(dashboard.removeWidget).toHaveBeenCalledExactlyOnceWith(addedId(), {
      forget: true,
    });
  });

  it('keeps the widget it added once the import is saved', () => {
    reviewCards();
    act(() => completeImportHandoff(addedId()));
    act(() => cancelImportHandoff(addedId()));
    expect(dashboard.removeWidget).not.toHaveBeenCalled();
  });

  it('keeps a widget that was already on the board when the import is cancelled', () => {
    dashboard.widgets.push({ id: 'fc1', type: 'flashcards', config: {} });
    reviewCards();
    expect(dashboard.addWidget).not.toHaveBeenCalled();
    act(() => cancelImportHandoff('fc1'));
    expect(dashboard.removeWidget).not.toHaveBeenCalled();
  });

  it('reads a dropped link on the server and never removes a Send for it', async () => {
    readDroppedPage.mockResolvedValue({
      status: 'read',
      item: {
        id: 'page:https://example.org/v',
        url: 'https://example.org/v',
        title: 'Vocab',
        platform: 'generic',
        selectionOnly: false,
        receivedAt: 1,
        images: [],
        blocks: [{ type: 'paragraph', text: 'cell, unit of life' }],
      },
    });
    renderHost();
    act(() => openImportScreen({ source: { url: 'https://example.org/v' } }));
    expect(readDroppedPage).toHaveBeenCalledWith('https://example.org/v');
    expect(await screen.findByText('Vocab')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    expect(dashboard.addWidget).toHaveBeenCalledWith('url', expect.anything());
    expect(inboxRemove).not.toHaveBeenCalled();
  });
});

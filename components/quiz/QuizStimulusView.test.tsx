import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { StimulusRenderer } from './QuizStimulusView';
import { WordBankFillContext } from './wordBankFill';
import type { QuizStimulus } from '@/types';

const audio = (overrides: Partial<QuizStimulus> = {}): QuizStimulus => ({
  id: 'stim-1',
  type: 'audio',
  url: 'https://example.com/clip.mp3',
  label: 'Listening clip',
  ...overrides,
});

const player = (container: HTMLElement) => container.querySelector('audio');

describe('StimulusRenderer play limit', () => {
  it('renders the player and the remaining count while plays are left', () => {
    const { container } = render(
      <StimulusRenderer stimulus={audio({ playLimit: 2 })} playsUsed={1} />
    );
    expect(player(container)).not.toBeNull();
    expect(screen.getByText('1 play remaining')).toBeTruthy();
  });

  it('blocks the player once the plays are used up', () => {
    const { container } = render(
      <StimulusRenderer stimulus={audio({ playLimit: 2 })} playsUsed={2} />
    );
    expect(player(container)).toBeNull();
    expect(screen.getByText('Play limit reached (2 plays).')).toBeTruthy();
  });

  it('treats an over-count as exhausted rather than showing negative plays', () => {
    const { container } = render(
      <StimulusRenderer stimulus={audio({ playLimit: 1 })} playsUsed={5} />
    );
    expect(player(container)).toBeNull();
    expect(screen.getByText('Play limit reached (1 play).')).toBeTruthy();
  });

  it('leaves an unlimited stimulus uncounted', () => {
    const { container } = render(
      <StimulusRenderer stimulus={audio()} playsUsed={99} />
    );
    expect(player(container)).not.toBeNull();
    expect(screen.queryByText(/plays? remaining/)).toBeNull();
  });

  it('counts a play only when the media reaches the end', () => {
    const onPlayCompleted = vi.fn();
    const { container } = render(
      <StimulusRenderer
        stimulus={audio({ playLimit: 2 })}
        playsUsed={0}
        onPlayCompleted={onPlayCompleted}
      />
    );
    const el = player(container);
    if (!el) throw new Error('expected an audio element');
    fireEvent.pause(el);
    expect(onPlayCompleted).not.toHaveBeenCalled();
    fireEvent.ended(el);
    expect(onPlayCompleted).toHaveBeenCalledWith('stim-1');
  });

  it('ignores the limit when enforcement is off (monitor and review views)', () => {
    const { container } = render(
      <StimulusRenderer
        stimulus={audio({ playLimit: 1 })}
        playsUsed={3}
        enforcePlayLimit={false}
      />
    );
    expect(player(container)).not.toBeNull();
    expect(screen.queryByText(/Play limit reached/)).toBeNull();
  });

  it('reports a load failure and offers a scoped reload', () => {
    const onLoadError = vi.fn();
    const { container } = render(
      <StimulusRenderer stimulus={audio()} onLoadError={onLoadError} />
    );
    const el = player(container);
    if (!el) throw new Error('expected an audio element');
    fireEvent.error(el);
    expect(onLoadError).toHaveBeenCalledWith('stim-1');
    expect(player(container)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /reload/i }));
    expect(player(container)).not.toBeNull();
  });
});

describe('StimulusRenderer text passage (D16)', () => {
  const passage = (text: string): QuizStimulus => ({
    id: 'stim-text',
    type: 'text',
    url: '',
    text,
    label: 'Reading',
  });

  it('shows the passage itself', () => {
    render(<StimulusRenderer stimulus={passage('The tide pool.')} />);
    expect(screen.getByText('The tide pool.')).toBeTruthy();
  });

  it('keeps the line breaks the author wrote', () => {
    const { container } = render(
      <StimulusRenderer stimulus={passage('Line one.\nLine two.')} />
    );
    const body = container.querySelector('[data-stimulus-id="stim-text"] div');
    expect(body?.className).toContain('whitespace-pre-wrap');
  });

  it('renders nothing to load, so there is no error card to show', () => {
    const onLoadError = vi.fn();
    const { container } = render(
      <StimulusRenderer stimulus={passage('Text.')} onLoadError={onLoadError} />
    );
    expect(container.querySelector('img,iframe,video,audio')).toBeNull();
    expect(onLoadError).not.toHaveBeenCalled();
  });

  it('survives a passage that is somehow missing its text', () => {
    const { container } = render(
      <StimulusRenderer stimulus={{ ...passage(''), text: undefined }} />
    );
    expect(
      container.querySelector('[data-stimulus-id="stim-text"]')
    ).toBeTruthy();
  });
});

describe('StimulusRenderer calculator', () => {
  const calc = (calculator?: QuizStimulus['calculator']): QuizStimulus => ({
    id: 'stim-calc',
    type: 'calculator',
    url: '',
    label: '',
    ...(calculator ? { calculator } : {}),
  });

  it.each([
    ['graphing', 'https://www.desmos.com/testing/minnesota/graphing'],
    ['scientific', 'https://www.desmos.com/testing/minnesota/scientific'],
    ['four-function', 'https://www.desmos.com/testing/minnesota/fourfunction'],
  ] as const)('frames the Desmos %s calculator', (kind, src) => {
    const { container } = render(<StimulusRenderer stimulus={calc(kind)} />);
    expect(container.querySelector('iframe')?.getAttribute('src')).toBe(src);
  });

  it('ignores the stored url and an unknown kind', () => {
    const odd = {
      ...calc(),
      url: 'https://evil.example',
      calculator: 'constructor',
    } as unknown as QuizStimulus;
    const { container } = render(<StimulusRenderer stimulus={odd} />);
    expect(container.querySelector('iframe')?.getAttribute('src')).toBe(
      'https://www.desmos.com/testing/minnesota/graphing'
    );
  });

  it('lets students change the type only when the teacher allows it', () => {
    const { container, rerender } = render(
      <StimulusRenderer stimulus={calc('scientific')} />
    );
    expect(screen.queryByRole('radiogroup')).toBeNull();
    rerender(
      <StimulusRenderer
        stimulus={{ ...calc('scientific'), calculatorSwitch: true }}
      />
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Four function' }));
    expect(container.querySelector('iframe')?.getAttribute('src')).toBe(
      'https://www.desmos.com/testing/minnesota/fourfunction'
    );
  });

  it('hides the student switch where the editor has its own', () => {
    render(
      <StimulusRenderer
        stimulus={{ ...calc(), calculatorSwitch: true }}
        calculatorSwitch={false}
      />
    );
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('cannot open popups that would leave the quiz', () => {
    const { container } = render(<StimulusRenderer stimulus={calc()} />);
    expect(
      container.querySelector('iframe')?.getAttribute('sandbox')
    ).not.toContain('allow-popups');
  });
});

describe('StimulusRenderer pdf fallback', () => {
  const pdf = (overrides: Partial<QuizStimulus> = {}): QuizStimulus => ({
    id: 'stim-pdf',
    type: 'pdf',
    url: 'https://example.com/source.pdf',
    label: 'Source',
    ...overrides,
  });

  afterEach(() => vi.unstubAllGlobals());

  it('shows the Drive preview without a warning when pdf.js cannot load a Drive file', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 403 })
    );
    const onLoadError = vi.fn();
    const { container } = render(
      <StimulusRenderer
        stimulus={pdf({ driveFileId: 'drive-1' })}
        onLoadError={onLoadError}
      />
    );
    await waitFor(() =>
      expect(container.querySelector('iframe')).not.toBeNull()
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onLoadError).not.toHaveBeenCalled();
  });

  it('still warns when a pasted PDF link has no fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 404 })
    );
    const onLoadError = vi.fn();
    render(<StimulusRenderer stimulus={pdf()} onLoadError={onLoadError} />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(onLoadError).toHaveBeenCalledWith('stim-pdf');
  });
});

describe('StimulusRenderer image zoom', () => {
  const image: QuizStimulus = {
    id: 'stim-img',
    type: 'image',
    url: 'https://example.com/map.png',
    label: 'Map',
  };

  afterEach(() => vi.restoreAllMocks());

  it('names the picture with its description and never the teacher-only label', () => {
    const { rerender } = render(
      <StimulusRenderer
        stimulus={{ ...image, alt: 'A map of the Mississippi River' }}
      />
    );
    expect(
      screen.getByRole('img', { name: 'A map of the Mississippi River' })
    ).toBeTruthy();
    rerender(<StimulusRenderer stimulus={image} />);
    expect(screen.queryByRole('img', { name: 'Map' })).toBeNull();
    expect(screen.getByRole('img', { name: 'Question stimulus' })).toBeTruthy();
  });

  it('holds the stored box before the picture loads', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const { container } = render(
      <StimulusRenderer stimulus={{ ...image, width: 1600, height: 800 }} />
    );
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.style.width).toBe('400px');
    expect(img.style.height).toBe('200px');
    expect(
      screen.getByTestId('image-stimulus-viewport').className
    ).not.toContain('min-h-40');
  });

  it('fits the image at 100% and scales it from the original file when zoomed', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const { container } = render(<StimulusRenderer stimulus={image} />);
    const img = container.querySelector('img') as HTMLImageElement;
    Object.defineProperty(img, 'naturalWidth', { value: 1600 });
    Object.defineProperty(img, 'naturalHeight', { value: 800 });
    fireEvent.load(img);
    expect(img.style.width).toBe('400px');

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(img.style.width).toBe('500px');
    expect(screen.getByRole('button', { name: 'Reset zoom' }).textContent).toBe(
      '125%'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }));
    expect(img.style.width).toBe('400px');
  });
});

describe('StimulusRenderer word bank', () => {
  const bank: QuizStimulus = {
    id: 'wb-1',
    type: 'word-bank',
    url: '',
    label: 'Word bank',
    text: 'Actor-Observer Bias\nIn-Group Bias\n\nStereotype',
  };

  it('fills the answer with the whole tapped line', () => {
    const fill = vi.fn();
    render(
      <WordBankFillContext.Provider value={fill}>
        <StimulusRenderer stimulus={bank} light />
      </WordBankFillContext.Provider>
    );
    expect(
      screen.getByText('Tap a choice to add it to your answer.')
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Actor-Observer Bias' })
    );
    expect(fill).toHaveBeenCalledWith('Actor-Observer Bias');
  });

  it('shows plain tiles where tapping does nothing', () => {
    render(<StimulusRenderer stimulus={bank} light />);
    expect(screen.getByText('Stereotype')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Stereotype' })).toBeNull();
    expect(
      screen.queryByText('Tap a choice to add it to your answer.')
    ).toBeNull();
  });
});

describe('StimulusRenderer image retries', () => {
  afterEach(() => vi.useRealTimers());
  const image: QuizStimulus = {
    id: 'stim-img',
    type: 'image',
    url: 'https://example.com/a.png',
    label: 'Picture',
  };
  const img = (c: HTMLElement) => c.querySelector('img');

  it('retries quietly twice before showing the Reload card', () => {
    vi.useFakeTimers();
    const onLoadError = vi.fn();
    const { container } = render(
      <StimulusRenderer stimulus={image} onLoadError={onLoadError} />
    );
    for (let i = 0; i < 2; i++) {
      const el = img(container);
      if (!el) throw new Error('expected an image');
      fireEvent.error(el);
      expect(img(container)).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(5000);
      });
    }
    const last = img(container);
    if (!last) throw new Error('expected an image');
    fireEvent.error(last);
    expect(onLoadError).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /reload/i }));
    expect(img(container)).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the stored box while a picture waits to retry', () => {
    vi.useFakeTimers();
    const width = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(400);
    const { container } = render(
      <StimulusRenderer stimulus={{ ...image, width: 1600, height: 800 }} />
    );
    fireEvent.error(img(container) as HTMLImageElement);
    expect(img(container)).toBeNull();
    const held = screen.getByTestId('image-stimulus-reserved');
    expect(held.style.width).toBe('400px');
    expect(held.style.height).toBe('200px');
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(img(container)).not.toBeNull();
    expect(screen.queryByTestId('image-stimulus-reserved')).toBeNull();
    width.mockRestore();
  });

  it('stops retrying once the picture loads', () => {
    vi.useFakeTimers();
    const onLoadError = vi.fn();
    const { container } = render(
      <StimulusRenderer stimulus={image} onLoadError={onLoadError} />
    );
    fireEvent.error(img(container) as HTMLImageElement);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    fireEvent.load(img(container) as HTMLImageElement);
    expect(img(container)).not.toBeNull();
    expect(onLoadError).not.toHaveBeenCalled();
  });
});

describe('StimulusRenderer Google Doc with passage tools', () => {
  const doc: QuizStimulus = {
    id: 'stim-doc',
    type: 'gdoc-embed',
    url: 'https://docs.google.com/document/d/abcdefghijkl123/edit',
    label: '',
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('draws the Doc as a PDF export so its text can be selected', async () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-key');
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 403 });
    vi.stubGlobal('fetch', fetchMock);
    const onLoadError = vi.fn();
    const { container } = render(
      <StimulusRenderer
        stimulus={doc}
        selectableText
        docAsPdf
        lineReader
        onLoadError={onLoadError}
      />
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      '/files/abcdefghijkl123/export?mimeType=application%2Fpdf'
    );
    await waitFor(() =>
      expect(container.querySelector('iframe')).not.toBeNull()
    );
    expect(onLoadError).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /guide bar/i })).toBeTruthy();
  });

  it('keeps the plain embed when no passage tool needs the text', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<StimulusRenderer stimulus={doc} />);
    expect(container.querySelector('iframe')).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the plain embed when only quotes are on', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      <StimulusRenderer stimulus={doc} selectableText />
    );
    expect(container.querySelector('iframe')).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

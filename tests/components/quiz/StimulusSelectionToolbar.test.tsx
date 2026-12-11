import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { StimulusSelectionToolbar } from '@/components/quiz/StimulusSelectionToolbar';
import {
  useStimulusAnnotations,
  type StimulusAnnotations,
} from '@/components/quiz/useStimulusAnnotations';

const rect = { top: 100, bottom: 120, left: 50, width: 80, height: 20 };

const flush = () =>
  act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

const selectPassage = async () => {
  const text = document.querySelector('#passage')?.firstChild;
  if (!text) throw new Error('passage missing');
  const range = document.createRange();
  range.setStart(text, 4);
  range.setEnd(text, 13);
  const selection = document.getSelection();
  if (!selection) throw new Error('no selection');
  selection.removeAllRanges();
  selection.addRange(range);
  document.dispatchEvent(new Event('selectionchange'));
  await flush();
};

describe('StimulusSelectionToolbar', () => {
  beforeEach(() => {
    Range.prototype.getBoundingClientRect = () => rect as DOMRect;
    document.body.innerHTML =
      '<div data-stimulus-quotable="true" data-stimulus-id="s1"><p id="passage">The effect was not large.</p></div>';
  });
  afterEach(() => {
    document.getSelection()?.removeAllRanges();
  });

  it('quotes the selection even when a tap clears it before the click', async () => {
    const onQuote = vi.fn();
    render(<StimulusSelectionToolbar onQuote={onQuote} />);
    await selectPassage();
    const button = screen.getByTestId('stimulus-quote-button');

    fireEvent.pointerDown(button);
    document.getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event('selectionchange'));
    fireEvent.pointerUp(button);
    await flush();
    fireEvent.click(screen.getByTestId('stimulus-quote-button'));

    expect(onQuote).toHaveBeenCalledWith({
      stimulusId: 's1',
      text: 'effect wa',
    });
  });

  it('ignores scrolling while no tools are open and repositions an open panel after a frame', async () => {
    render(<StimulusSelectionToolbar onQuote={vi.fn()} />);
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    fireEvent.scroll(window);
    expect(rafSpy).not.toHaveBeenCalled();
    await selectPassage();
    rafSpy.mockClear();
    const panelStyle = () =>
      screen
        .getByTestId('stimulus-quote-button')
        .closest<HTMLElement>('[style]')
        ?.getAttribute('style');
    const before = panelStyle();
    Range.prototype.getBoundingClientRect = () =>
      ({ ...rect, top: 300, bottom: 320 }) as DOMRect;
    fireEvent.scroll(window);
    await flush();
    expect(rafSpy).toHaveBeenCalled();
    expect(before).toBeTruthy();
    expect(panelStyle()).not.toEqual(before);
    rafSpy.mockRestore();
  });

  it('hides when the selection clears without a press', async () => {
    render(<StimulusSelectionToolbar onQuote={vi.fn()} />);
    await selectPassage();
    document.getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event('selectionchange'));
    await flush();
    expect(screen.queryByTestId('stimulus-quote-button')).toBeNull();
  });
});

describe('StimulusSelectionToolbar highlights', () => {
  beforeEach(() => {
    Range.prototype.getBoundingClientRect = () => rect as DOMRect;
    document.body.innerHTML =
      '<div data-stimulus-quotable="true" data-stimulus-id="s1"><p id="passage" data-annotate-root="text">The effect was not large.</p></div>';
  });
  afterEach(() => {
    document.getSelection()?.removeAllRanges();
  });

  const api = () => ({
    list: [],
    highlight: vi.fn(() => 'h1'),
    setColor: vi.fn(),
    setNote: vi.fn(),
    remove: vi.fn(),
  });

  it('highlights the selected words in the picked color without a quote button', async () => {
    const annotations = api();
    render(<StimulusSelectionToolbar annotations={annotations} />);
    await selectPassage();
    expect(screen.queryByTestId('stimulus-quote-button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Blue highlight' }));
    expect(annotations.highlight).toHaveBeenCalledWith(
      [{ stimulusId: 's1', part: 'text', start: 4, end: 13 }],
      'blue'
    );
  });

  it('offers highlights and the quote together', async () => {
    render(<StimulusSelectionToolbar onQuote={vi.fn()} annotations={api()} />);
    await selectPassage();
    expect(screen.getByTestId('stimulus-quote-button')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Note' })).toBeTruthy();
  });

  const Live: React.FC<{ onApi: (api: StimulusAnnotations) => void }> = ({
    onApi,
  }) => {
    const api = useStimulusAnnotations(null);
    onApi(api);
    return <StimulusSelectionToolbar annotations={api} />;
  };

  it('keeps the tools open after a color so a note can follow', async () => {
    let api: StimulusAnnotations | undefined;
    render(<Live onApi={(a) => (api = a)} />);
    await selectPassage();
    fireEvent.click(screen.getByRole('button', { name: 'Blue highlight' }));
    await flush();
    expect(
      screen.getByRole('button', { name: 'Blue highlight' })
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), {
      target: { value: 'Main idea' },
    });
    expect(api?.list).toEqual([
      expect.objectContaining({ color: 'blue', note: 'Main idea' }),
    ]);
  });

  it('repositions an open note panel after a scroll frame', async () => {
    render(<Live onApi={() => undefined} />);
    await selectPassage();
    fireEvent.click(screen.getByRole('button', { name: 'Blue highlight' }));
    await flush();
    const panelStyle = () =>
      screen
        .getByRole('textbox', { name: 'Note' })
        .closest<HTMLElement>('[style]')
        ?.getAttribute('style');
    const before = panelStyle();
    Range.prototype.getBoundingClientRect = () =>
      ({ ...rect, top: 300, bottom: 320 }) as DOMRect;
    fireEvent.scroll(window);
    await flush();
    expect(before).toBeTruthy();
    expect(panelStyle()).not.toEqual(before);
  });

  it('opens a new highlight with an empty note box', async () => {
    render(<Live onApi={() => undefined} />);
    await selectPassage();
    fireEvent.click(screen.getByRole('button', { name: 'Pink highlight' }));
    await flush();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), {
      target: { value: 'First note' },
    });
    fireEvent.keyUp(document, { key: 'Escape' });
    await flush();
    await selectPassage();
    fireEvent.click(screen.getByRole('button', { name: 'Green highlight' }));
    await flush();
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveValue('');
  });

  it('starts a yellow highlight when the note box is used first', async () => {
    let api: StimulusAnnotations | undefined;
    render(<Live onApi={(a) => (api = a)} />);
    await selectPassage();
    fireEvent.focus(screen.getByRole('textbox', { name: 'Note' }));
    await flush();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), {
      target: { value: 'Check this' },
    });
    expect(api?.list).toEqual([
      expect.objectContaining({ color: 'yellow', note: 'Check this' }),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete highlight' }));
    expect(api?.list).toEqual([]);
  });
});

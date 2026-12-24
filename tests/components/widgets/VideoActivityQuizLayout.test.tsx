import React, { useImperativeHandle } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { VideoActivityEditorModal } from '@/components/widgets/VideoActivityWidget/components/VideoActivityEditorModal';
import type { TimelineProps } from '@/components/widgets/VideoActivityWidget/components/Timeline';
import type { VideoActivityData, VideoActivityQuestion } from '@/types';

const seekTo = vi.hoisted(() => vi.fn());

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-test' },
    canAccessFeature: () => false,
  }),
}));

vi.mock('@/components/common/EditorWorkspace', () => ({
  EditorWorkspace: ({
    contextPane,
    detailPane,
    onSave,
  }: {
    contextPane: React.ReactNode;
    detailPane: React.ReactNode;
    onSave: () => void;
  }) => (
    <div>
      <div data-testid="context-pane">{contextPane}</div>
      <div data-testid="detail-pane">{detailPane}</div>
      <button onClick={onSave}>Save Activity</button>
    </div>
  ),
}));

vi.mock('@/components/quiz/targets/TargetPicker', () => ({
  TargetPicker: ({
    title,
    onApply,
  }: {
    title: string;
    onApply: (tags: unknown[], mode: 'add' | 'replace') => void;
  }) => (
    <button
      onClick={() =>
        onApply([{ id: 't1', kind: 'standard', label: 'S1' }], 'add')
      }
    >
      {title}
    </button>
  ),
}));

vi.mock('@/components/widgets/VideoActivityWidget/components/Timeline', () => ({
  Timeline: ({
    handleRef,
    questions,
    notes,
    onSelectQuestion,
    renderToolbar,
  }: TimelineProps) => {
    useImperativeHandle(handleRef, () => ({
      seekTo,
      getCurrentTime: () => 42,
    }));
    return (
      <div data-testid="timeline">
        {questions.map((q) => (
          <button
            key={q.id}
            aria-label={`Marker ${q.text}`}
            onClick={() => onSelectQuestion?.(q.id)}
          />
        ))}
        {notes?.map((n) => (
          <button
            key={n.id}
            aria-label={`Note marker ${n.text}`}
            onClick={() => onSelectQuestion?.(n.id)}
          />
        ))}
        {renderToolbar?.(42)}
      </div>
    );
  },
}));

const mc = (
  over: Partial<VideoActivityQuestion> = {}
): VideoActivityQuestion => ({
  id: 'q1',
  text: 'What is mitosis?',
  type: 'MC',
  correctAnswer: 'Cell division',
  incorrectAnswers: ['Photosynthesis', 'Respiration'],
  timeLimit: 30,
  timestamp: 10,
  ...over,
});

const activity = (questions: VideoActivityQuestion[]): VideoActivityData => ({
  id: 'va-1',
  title: 'Cells',
  youtubeUrl: 'https://youtube.com/watch?v=abcdefghijk',
  questions,
  createdAt: 1,
  updatedAt: 2,
});

const renderEditor = (questions: VideoActivityQuestion[]) => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <VideoActivityEditorModal
      isOpen
      activity={activity(questions)}
      onClose={vi.fn()}
      onSave={onSave}
      autosave={false}
    />
  );
  return onSave;
};

const saved = async (
  onSave: ReturnType<typeof vi.fn>
): Promise<VideoActivityQuestion[]> => {
  fireEvent.click(screen.getByRole('button', { name: 'Save Activity' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  return (onSave.mock.calls[0][0] as VideoActivityData).questions;
};

describe('Video Activity editor on the Quiz layout', () => {
  beforeEach(() => {
    seekTo.mockClear();
  });

  it('has no Settings tab and keeps the saved behavior', async () => {
    const behavior = {
      sessionMode: 'student' as const,
      sessionOptions: { tabWarningsEnabled: false },
      attemptLimit: 3,
    };
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <VideoActivityEditorModal
        isOpen
        activity={activity([mc()])}
        behavior={behavior}
        onClose={vi.fn()}
        onSave={onSave}
        autosave={false}
      />
    );
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save Activity' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][1]).toEqual(behavior);
  });

  it('shows the open question with its time and the Quiz fields without Time Limit', () => {
    renderEditor([mc()]);
    expect(screen.getByLabelText<HTMLInputElement>('Time in video').value).toBe(
      '00:10'
    );
    expect(screen.getByRole('combobox', { name: 'Type' })).toBeTruthy();
    expect(screen.getByLabelText('Time in video')).toBeTruthy();
    expect(screen.queryByText(/Time Limit/i)).toBeNull();
    const types = [
      ...screen
        .getByRole('combobox', { name: 'Type' })
        .querySelectorAll('option'),
    ].map((o) => o.textContent);
    expect(types).toEqual([
      'Multiple Choice',
      'Fill in the Blank',
      'Short Answer',
    ]);
  });

  it('clicking a marker opens its question and seeks the video', () => {
    renderEditor([mc(), mc({ id: 'q2', timestamp: 30, text: 'Second' })]);
    fireEvent.click(screen.getByLabelText('Marker Second'));
    expect(seekTo).toHaveBeenCalledWith(30);
    expect(screen.getByText(/Question 2 of 2/)).toBeTruthy();
  });

  it('arrows and the question menu step through questions', () => {
    renderEditor([
      mc(),
      mc({ id: 'q2', timestamp: 30, text: 'Second' }),
      mc({ id: 'q3', timestamp: 50, text: 'Third' }),
    ]);
    const prev = screen.getByRole('button', { name: 'Previous question' });
    const next = screen.getByRole('button', { name: 'Next question' });
    expect(prev).toHaveProperty('disabled', true);
    fireEvent.click(next);
    expect(screen.getByText(/Question 2 of 3/)).toBeTruthy();
    expect(seekTo).toHaveBeenLastCalledWith(30);
    fireEvent.change(screen.getByLabelText('Jump to question'), {
      target: { value: 'q3' },
    });
    expect(screen.getByText(/Question 3 of 3/)).toBeTruthy();
    expect(next).toHaveProperty('disabled', true);
    fireEvent.click(prev);
    expect(screen.getByText(/Question 2 of 3/)).toBeTruthy();
  });

  it('shows formatted question text plainly in the question list', () => {
    renderEditor([mc({ text: 'In *Hamlet* pick' })]);
    expect(
      [
        ...screen.getByLabelText('Jump to question').querySelectorAll('option'),
      ].map((o) => o.textContent)
    ).toEqual(['1. 00:10  In Hamlet pick']);
  });

  it('deleting the open question opens the next one', async () => {
    const onSave = renderEditor([
      mc(),
      mc({ id: 'q2', timestamp: 30, text: 'Second' }),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete question' }));
    expect(screen.getByText(/Question 1 of 1/)).toBeTruthy();
    expect(
      screen.getByRole('textbox', { name: 'Question prompt' }).textContent
    ).toBe('Second');
    const qs = await saved(onSave);
    expect(qs.map((q) => q.id)).toEqual(['q2']);
  });

  it('saves prompt and option edits in the Video Activity shape', async () => {
    const onSave = renderEditor([mc()]);
    const prompt = screen.getByRole('textbox', { name: 'Question prompt' });
    prompt.innerHTML = '<p>Edited prompt</p>';
    fireEvent.input(prompt);
    fireEvent.change(screen.getByLabelText('Option B'), {
      target: { value: 'Light' },
    });
    const [q] = await saved(onSave);
    expect(q.text).toBe('Edited prompt');
    expect(q.correctAnswer).toBe('Cell division');
    expect(q.incorrectAnswers).toEqual(['Light', 'Respiration']);
    expect(q.timestamp).toBe(10);
  });

  it('turns on several correct answers as a Multi-Answer question', async () => {
    const onSave = renderEditor([mc()]);
    fireEvent.click(screen.getByLabelText('Multiple correct answers'));
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Option B is correct' })
    );
    const [q] = await saved(onSave);
    expect(q.type).toBe('MA');
    expect(q.correctAnswer).toBe('Cell division|Photosynthesis');
    expect(q.incorrectAnswers).toEqual(['Respiration']);
  });

  it('switches to Fill in the Blank and stores other answers as acceptable variants', async () => {
    const onSave = renderEditor([mc()]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), {
      target: { value: 'FIB' },
    });
    fireEvent.change(
      screen.getByPlaceholderText('Enter the definitive answer'),
      {
        target: { value: 'mitosis' },
      }
    );
    fireEvent.click(screen.getByText(/^Add (?!at|note)/));
    fireEvent.change(screen.getAllByRole('textbox').at(-1) as HTMLElement, {
      target: { value: 'cell division' },
    });
    const [q] = await saved(onSave);
    expect(q.type).toBe('FIB');
    expect(q.correctAnswer).toBe('mitosis');
    expect(q.incorrectAnswers).toEqual([]);
    expect(q.acceptableVariants).toEqual(['cell division']);
    expect(q).not.toHaveProperty('alternateAnswers');
  });

  it('Use current time moves the question to the playhead', async () => {
    const onSave = renderEditor([mc()]);
    fireEvent.click(screen.getByText('Use current time'));
    expect(screen.getByLabelText<HTMLInputElement>('Time in video').value).toBe(
      '00:42'
    );
    const [q] = await saved(onSave);
    expect(q.timestamp).toBe(42);
  });

  it('Use current time skips a second another question already uses', () => {
    renderEditor([mc(), mc({ id: 'q2', timestamp: 42, text: 'At 42' })]);
    fireEvent.click(screen.getByText('Use current time'));
    expect(screen.getByLabelText<HTMLInputElement>('Time in video').value).toBe(
      '00:43'
    );
  });

  it('Add at the playhead opens a new question there', () => {
    renderEditor([mc()]);
    fireEvent.click(screen.getByText('Add at 0:42'));
    expect(screen.getByText(/Question 2 of 2/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Time in video').value).toBe(
      '00:42'
    );
  });

  it('Duplicate copies a question one second later', async () => {
    const onSave = renderEditor([
      mc({ targets: [{ id: 't1', kind: 'standard', label: 'S1' } as never] }),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate question' }));
    const qs = await saved(onSave);
    expect(qs).toHaveLength(2);
    expect(qs[1]).toMatchObject({ text: 'What is mitosis?', timestamp: 11 });
    expect(qs[1].id).not.toBe(qs[0].id);
  });

  it('Tag all tags every question', async () => {
    const onSave = renderEditor([mc(), mc({ id: 'q2', timestamp: 20 })]);
    fireEvent.click(screen.getByRole('button', { name: 'Tag all' }));
    fireEvent.click(screen.getByText('Tag all 2 questions'));
    const qs = await saved(onSave);
    expect(qs.map((q) => q.targets?.[0]?.id)).toEqual(['t1', 't1']);
  });

  it('Add menu Note opens a new note in the detail pane and saves it', async () => {
    const onSave = renderEditor([mc()]);
    fireEvent.click(screen.getByRole('button', { name: 'More ways to add' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Note' }));
    expect(screen.getByText(/Note 1 of 1/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Time in video').value).toBe(
      '00:42'
    );
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'Watch the spindle form.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Activity' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const data = onSave.mock.calls[0][0] as VideoActivityData;
    expect(data.notes).toEqual([
      expect.objectContaining({
        timestamp: 42,
        text: 'Watch the spindle form.',
      }),
    ]);
  });

  it('a note marker opens the note, and Delete note removes it', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <VideoActivityEditorModal
        isOpen
        activity={{
          ...activity([mc()]),
          notes: [{ id: 'n1', timestamp: 30, text: 'Pause and sketch.' }],
        }}
        onClose={vi.fn()}
        onSave={onSave}
        autosave={false}
      />
    );
    fireEvent.click(screen.getByLabelText('Note marker Pause and sketch.'));
    expect(seekTo).toHaveBeenCalledWith(30);
    expect(screen.getByLabelText<HTMLTextAreaElement>('Note').value).toBe(
      'Pause and sketch.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    expect(screen.getByText(/Question 1 of 1/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save Activity' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect((onSave.mock.calls[0][0] as VideoActivityData).notes ?? []).toEqual(
      []
    );
  });

  it('Next steps from a question to the note after it', () => {
    render(
      <VideoActivityEditorModal
        isOpen
        activity={{
          ...activity([mc()]),
          notes: [{ id: 'n1', timestamp: 30, text: 'Pause and sketch.' }],
        }}
        onClose={vi.fn()}
        onSave={vi.fn()}
        autosave={false}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next note' }));
    expect(screen.getByText(/Note 1 of 1/)).toBeTruthy();
  });

  it('opens the first note when the activity has only notes', () => {
    render(
      <VideoActivityEditorModal
        isOpen
        activity={{
          ...activity([]),
          notes: [{ id: 'n1', timestamp: 30, text: 'Pause and sketch.' }],
        }}
        onClose={vi.fn()}
        onSave={vi.fn()}
        autosave={false}
      />
    );
    expect(screen.getByText(/Note 1 of 1/)).toBeTruthy();
  });
});

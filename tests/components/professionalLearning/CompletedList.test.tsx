import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CompletedList } from '@/components/professionalLearning/learn/CompletedList';
import { parseRecord } from '@/config/professionalLearningRecords';
import { newPath } from '@/config/professionalLearningPaths';
import type { LearnerData } from '@/components/professionalLearning/useLearnerData';

const { copyText, printHtmlDocument } = vi.hoisted(() => ({
  copyText: vi.fn((_text: string) => Promise.resolve(true)),
  printHtmlDocument: vi.fn(),
}));
vi.mock('@/utils/copyText', () => ({ copyText }));
vi.mock('@/utils/printHtmlDocument', async (load) => ({
  ...(await load<typeof import('@/utils/printHtmlDocument')>()),
  printHtmlDocument,
}));

const record = (id: string, title: string, completedAt: number) => {
  const r = parseRecord(id, {
    email: 't@orono.k12.mn.us',
    moduleId: `module-${id}`,
    participant: 'Tess Teacher',
    title,
    provider: 'Orono Public Schools',
    hours: 2,
    category: 'C',
    topics: [],
    objective: 'Learn it.',
    sponsor: 'Pat Author',
    startedAt: completedAt - 1000,
    completedAt,
    score: null,
    certificateCode: `CODE${id}`,
  });
  if (!r) throw new Error('bad record');
  return r;
};

const data = (records: LearnerData['records']): LearnerData => ({
  facts: null,
  modules: new Map(),
  paths: new Map(),
  mine: [],
  progress: new Map(),
  records,
  error: false,
});

describe('CompletedList', () => {
  it('shows an empty state with no records', () => {
    render(
      <CompletedList data={data([])} onOpen={vi.fn()} onOpenPath={vi.fn()} />
    );
    expect(screen.getByText('Nothing completed yet')).toBeInTheDocument();
  });

  it('lists records newest first', () => {
    render(
      <CompletedList
        data={data([record('a', 'Older', 1000), record('b', 'Newer', 5000)])}
        onOpen={vi.fn()}
        onOpenPath={vi.fn()}
      />
    );
    const titles = screen
      .getAllByText(/Older|Newer/)
      .map((el) => el.textContent);
    expect(titles).toEqual(['Newer', 'Older']);
  });

  it('copies the Keep Certified fields and prints the certificate', async () => {
    render(
      <CompletedList
        data={data([record('a', 'Data privacy', 1000)])}
        onOpen={vi.fn()}
        onOpenPath={vi.fn()}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Copy for Keep Certified/ })
    );
    await waitFor(() => expect(screen.getByText('Copied')).toBeInTheDocument());
    const text = copyText.mock.calls[0][0];
    expect(text).toContain('Title: Data privacy');
    expect(text).toContain('Clock hours: 2');
    expect(text).toContain('Certificate code: CODEa');

    fireEvent.click(screen.getByRole('button', { name: /Certificate/ }));
    expect(printHtmlDocument).toHaveBeenCalledTimes(1);
    expect(printHtmlDocument.mock.calls[0][0]).toHaveProperty('beforePrint');
  });

  it('says so when copying fails', async () => {
    copyText.mockResolvedValueOnce(false);
    render(
      <CompletedList
        data={data([record('a', 'Data privacy', 1000)])}
        onOpen={vi.fn()}
        onOpenPath={vi.fn()}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Copy for Keep Certified/ })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Couldn’t copy. Try again.'
    );
  });

  it('shows a path record and opens its path', () => {
    const base = record('p', 'New teacher onboarding', 1000);
    const pathRecord = {
      ...base,
      moduleId: 'path-1',
      hours: 0,
      kind: 'path' as const,
      moduleTitles: ['Classroom routines', 'Data privacy'],
    };
    const onOpenPath = vi.fn();
    const withPath = {
      ...data([pathRecord]),
      paths: new Map([
        ['path-1', newPath('path-1', 'a@orono.k12.mn.us', 'A', 1)],
      ]),
    };
    render(
      <CompletedList data={withPath} onOpen={vi.fn()} onOpenPath={onOpenPath} />
    );
    expect(
      screen.getByText(/^Path · 2 modules · Completed/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('New teacher onboarding'));
    expect(onOpenPath).toHaveBeenCalledWith('path-1');
  });

  it('stretches a record open button over its row and keeps the row buttons', () => {
    const onOpen = vi.fn();
    const withModule = {
      ...data([record('a', 'Data privacy', 1000)]),
      modules: new Map([['module-a', {}]]) as unknown as LearnerData['modules'],
    };
    render(
      <CompletedList data={withModule} onOpen={onOpen} onOpenPath={vi.fn()} />
    );
    const open = screen.getByRole('button', { name: /Data privacy/ });
    expect(open.className).toContain('after:inset-0');
    fireEvent.click(open);
    fireEvent.click(screen.getByRole('button', { name: /Certificate/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith('module-a');
  });
});

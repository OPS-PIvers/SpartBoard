import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { NoteEditorPane } from '@/components/plc/teams/notes/NoteEditorPane';
import type {
  Plc,
  PlcAssessmentAggregate,
  PlcCommonAssessment,
  PlcNote,
} from '@/types';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));

vi.mock('@/components/plc/bodies/PlcNoteRichEditor', () => ({
  PlcNoteRichEditor: () => null,
}));

vi.mock('@/components/plc/teams/notes/useNoteDraft', () => ({
  useNoteDraft: ({ note }: { note: PlcNote }) => ({
    ready: true,
    body: '',
    blocks: note.blocks,
    actionItems: [],
    title: note.title,
    setTitle: vi.fn(),
    setBody: vi.fn(),
    updateBlocks: vi.fn(),
    setActionItems: vi.fn(),
  }),
}));

const note = {
  id: 'n1',
  title: 'Meeting',
  blocks: [
    {
      id: 'b1',
      kind: 'data',
      section: '',
      assessmentId: 'hidden-video',
      createdBy: 'u1',
      createdAt: 1,
    },
  ],
} as unknown as PlcNote;

describe('NoteEditorPane data block picker', () => {
  it('shows "Assessment" when the block assessment is not in the list', () => {
    render(
      <NoteEditorPane
        plc={{ id: 'p1' } as Plc}
        note={note}
        uid="u1"
        canEdit
        collab={false}
        members={[]}
        template={[]}
        assessments={[{ id: 'q1', title: 'Unit 4 CFA' } as PlcCommonAssessment]}
        aggregates={[
          {
            assessmentId: 'q1',
            perQuestion: [],
            contributorUids: [],
          } as unknown as PlcAssessmentAggregate,
        ]}
        targets={[]}
        updateNote={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    const picker = screen.getByRole<HTMLSelectElement>('combobox', {
      name: 'Assessment',
    });
    expect(picker.value).toBe('');
    expect(picker.selectedOptions[0].textContent).toBe('Assessment');
  });
});

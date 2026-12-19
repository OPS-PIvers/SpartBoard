import type { QuizQuestion } from '@/types';
import type { PaperSheetEntry } from './paperPageMap';
import {
  promptHeaderRows,
  questionSlotLines,
  questionSlotsFor,
} from './paperPageMap';
import { BLOCK_GAP_MM } from './paperSheetStimulusBlocks';
import {
  QUESTION_CHOICE_TOP_MM,
  QUESTION_GRID_BOTTOM_MM,
  QUESTION_GRID_TOP_MM,
  QUESTION_STEM_H_MM,
  WRITTEN_LINE_PITCH_MM,
} from './paperSheetLayout';
import { PAPER_FULL_PAGE_LINES, paperBoxLines } from './paperWritten';
import type {
  SheetResourcePage,
  SheetStimuliPlan,
  SheetStimulusBlock,
} from './paperSheetStimulusBlocks';

export interface SheetStimuliSet {
  entries: readonly PaperSheetEntry[];
  mapIds: readonly string[];
  slots?: readonly PaperSheetEntry[];
  plan: SheetStimuliPlan;
}

function fitsInFlow(slot: PaperSheetEntry, blockMm: number): boolean {
  if (slot.kind !== 'written') return true;
  const lines = slot.blanks ?? questionSlotLines(questionSlotsFor(slot.size));
  const room =
    blockMm + 2 * BLOCK_GAP_MM - (QUESTION_CHOICE_TOP_MM - QUESTION_STEM_H_MM);
  return (
    QUESTION_CHOICE_TOP_MM + room + lines * WRITTEN_LINE_PITCH_MM <=
    QUESTION_GRID_BOTTOM_MM - QUESTION_GRID_TOP_MM
  );
}

export interface SheetStimuliForSet {
  rows: Map<string, SheetStimulusBlock>;
  written: Record<string, SheetStimulusBlock>;
  prompts: Record<string, SheetStimulusBlock>;
  pagesBefore: Record<string, SheetResourcePage[]>;
}

export interface SheetStimuliLayout {
  sets: SheetStimuliForSet[];
  stimulusMm: Record<string, number>;
  promptIds: Set<string>;
}

export function layoutSheetStimuli(
  sets: readonly SheetStimuliSet[],
  promptIds: ReadonlySet<string>
): SheetStimuliLayout {
  const stimulusMm: Record<string, number> = {};
  const prompted = new Set<string>();
  const out = sets.map((set): SheetStimuliForSet => {
    const rows = new Map<string, SheetStimulusBlock>();
    const written: Record<string, SheetStimulusBlock> = {};
    const prompts: Record<string, SheetStimulusBlock> = {};
    const pagesBefore: Record<string, SheetResourcePage[]> = {};
    set.entries.forEach((entry, i) => {
      const block = set.plan.blocks.get(entry.questionId);
      const mapId = set.mapIds[i] ?? entry.questionId;
      const before = set.plan.pagesBefore.get(entry.questionId);
      if (before) pagesBefore[mapId] = before;
      if (!block) return;
      const slot = set.slots?.[i] ?? entry;
      if (
        slot.kind === 'written' &&
        (promptIds.has(mapId) ||
          paperBoxLines(slot.size) >= PAPER_FULL_PAGE_LINES ||
          !fitsInFlow(slot, block.heightMm))
      ) {
        prompts[mapId] = block;
        prompted.add(mapId);
        return;
      }
      if (entry.kind === 'mc') rows.set(entry.questionId, block);
      else written[mapId] = block;
      stimulusMm[mapId] = Math.max(stimulusMm[mapId] ?? 0, block.heightMm);
    });
    return { rows, written, prompts, pagesBefore };
  });
  for (const forSet of out) {
    for (const [mapId, block] of Object.entries(forSet.written)) {
      if (!prompted.has(mapId)) continue;
      forSet.prompts[mapId] = block;
      delete forSet.written[mapId];
      delete stimulusMm[mapId];
    }
  }
  return { sets: out, stimulusMm, promptIds: prompted };
}

export function blockPromptRows(
  layout: SheetStimuliLayout,
  sets: readonly SheetStimuliSet[],
  questionsById: ReadonlyMap<string, Pick<QuizQuestion, 'text'>>,
  labelled: boolean
): Record<string, number> {
  const out: Record<string, number> = {};
  layout.sets.forEach((forSet, k) => {
    const set = sets[k];
    set.entries.forEach((entry, i) => {
      const mapId = set.mapIds[i] ?? entry.questionId;
      const block = forSet.prompts[mapId];
      if (!block) return;
      const text = questionsById.get(entry.questionId)?.text ?? '';
      const rows = promptHeaderRows(text, 0, labelled, block.heightMm);
      out[mapId] = Math.max(out[mapId] ?? 0, rows);
    });
  });
  return out;
}

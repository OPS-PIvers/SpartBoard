import type {
  QuizBankSlot,
  QuizData,
  QuizOrderEntry,
  QuizQuestion,
  QuizSection,
  QuizStimulus,
} from '@/types';
import { quizOrder } from '@/utils/questionBanks';

type MergedContent = Pick<
  QuizData,
  | 'questions'
  | 'stimuli'
  | 'paperSheetStimuli'
  | 'bankSlots'
  | 'order'
  | 'sections'
  | 'language'
>;

const withoutId = ({ id: _id, ...rest }: { id: string }): string =>
  JSON.stringify(rest);

export function mergeQuizContent(
  sources: readonly QuizData[],
  removed: ReadonlySet<QuizQuestion> = new Set(),
  newId: () => string = () => crypto.randomUUID()
): MergedContent {
  const questions: QuizQuestion[] = [];
  const bankSlots: QuizBankSlot[] = [];
  const sections: QuizSection[] = [];
  const order: QuizOrderEntry[] = [];
  const paperSheetStimuli = new Map<
    string,
    NonNullable<QuizData['paperSheetStimuli']>[number]
  >();
  const stimulusByContent = new Map<string, QuizStimulus>();

  for (const source of sources) {
    const stimulusIds = new Map<string, string>();
    for (const stimulus of source.stimuli ?? []) {
      const content = withoutId(stimulus);
      const kept = stimulusByContent.get(content) ?? {
        ...stimulus,
        id: newId(),
      };
      stimulusByContent.set(content, kept);
      stimulusIds.set(stimulus.id, kept.id);
    }
    const remap = (ids: readonly string[] | undefined) =>
      ids && [...new Set(ids.flatMap((id) => stimulusIds.get(id) ?? []))];
    const groups = new Map<string, string>();
    const groupFor = (group: string) => {
      const next = groups.get(group) ?? newId();
      groups.set(group, next);
      return next;
    };
    const entryIds = new Map<string, string>();

    for (const q of source.questions) {
      if (removed.has(q)) continue;
      const id = newId();
      entryIds.set(`question:${q.id}`, id);
      const copy: QuizQuestion = { ...q, id };
      if (q.stimulusIds) copy.stimulusIds = remap(q.stimulusIds);
      if (q.modifiedStimulusIds)
        copy.modifiedStimulusIds = remap(q.modifiedStimulusIds);
      if (q.modifiedLevel2?.stimulusIds)
        copy.modifiedLevel2 = {
          ...q.modifiedLevel2,
          stimulusIds: remap(q.modifiedLevel2.stimulusIds),
        };
      if (q.passageRef) {
        const stimulusId = stimulusIds.get(q.passageRef.stimulusId);
        if (stimulusId) copy.passageRef = { ...q.passageRef, stimulusId };
        else delete copy.passageRef;
      }
      if (q.partGroup) copy.partGroup = groupFor(q.partGroup);
      questions.push(copy);
    }
    for (const slot of source.bankSlots ?? []) {
      const id = newId();
      entryIds.set(`slot:${slot.id}`, id);
      bankSlots.push({
        ...slot,
        id,
        ...(slot.stimulusIds ? { stimulusIds: remap(slot.stimulusIds) } : {}),
      });
    }
    for (const section of source.sections ?? []) {
      const id = newId();
      entryIds.set(`section:${section.id}`, id);
      sections.push({ ...section, id });
    }
    for (const sheet of source.paperSheetStimuli ?? [])
      paperSheetStimuli.set(sheet.id, sheet);

    const entries = quizOrder(source).flatMap((entry) => {
      const id = entryIds.get(`${entry.kind}:${entry.id}`);
      return id ? [{ kind: entry.kind, id }] : [];
    });
    const joinsEarlierSection =
      order.some((entry) => entry.kind === 'section') &&
      entries.length > 0 &&
      entries[0].kind !== 'section';
    if (joinsEarlierSection) {
      const id = newId();
      sections.push({ id, title: source.title || 'Untitled' });
      order.push({ kind: 'section', id });
    }
    order.push(...entries);
  }

  const languages = new Set(sources.map((s) => s.language ?? ''));
  const [language] = languages;
  const stimuli = [...stimulusByContent.values()];
  return {
    questions,
    ...(stimuli.length > 0 ? { stimuli } : {}),
    ...(paperSheetStimuli.size > 0
      ? { paperSheetStimuli: [...paperSheetStimuli.values()] }
      : {}),
    ...(bankSlots.length > 0 ? { bankSlots } : {}),
    ...(sections.length > 0 ? { sections } : {}),
    ...(bankSlots.length > 0 || sections.length > 0 ? { order } : {}),
    ...(languages.size === 1 && language ? { language } : {}),
  };
}

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { rekeyOptionExplanations } from '@/utils/quizExplanations';
import {
  QuizBankSlot,
  QuizData,
  QuizOrderEntry,
  QuestionTargetTag,
  QuizQuestion,
  QuizQuestionType,
  QuizSection,
  QuizStimulus,
} from '@/types';
import {
  GeneratedQuestion,
  buildPromptWithFileContext,
  generateQuiz,
  type QuizGenType,
  type QuizTypeCounts,
} from '@/utils/ai';
import {
  mergeTargets,
  quizOrder,
  randomBankSlots,
} from '@/utils/questionBanks';
import {
  addPartAfter,
  dropLonePartGroups,
  insertAfterParts,
  orderKeepingParts,
  questionsInOrder,
  questionsReducer,
  sectionInsertIndex,
  unlinkPart,
} from '@/utils/quizPartEditing';
import { withoutPartFields } from '@/utils/quizPartGroups';
import {
  followPassageRefs,
  withoutPassageRef,
  type QuotedMemory,
} from '@/utils/quizPassage';

const dropFromOrder = (
  order: QuizOrderEntry[],
  ids: ReadonlySet<string>
): QuizOrderEntry[] => order.filter((e) => !ids.has(e.id));

const nextSelectionAfterRemove = (
  order: QuizOrderEntry[],
  id: string
): string | null => {
  const idx = order.findIndex((e) => e.id === id);
  const next = order.filter((e) => e.id !== id);
  if (next.length === 0) return null;
  return next[Math.min(Math.max(idx, 0), next.length - 1)]?.id ?? null;
};

const withSlotStimulus = (
  slot: QuizBankSlot,
  stimulusId: string,
  attached: boolean
): QuizBankSlot => {
  const current = slot.stimulusIds ?? [];
  if (current.includes(stimulusId) === attached) return slot;
  const next = attached
    ? [...current, stimulusId]
    : current.filter((sid) => sid !== stimulusId);
  const { stimulusIds: _drop, ...rest } = slot;
  return next.length > 0 ? { ...rest, stimulusIds: next } : rest;
};

const DEFAULT_AI_TYPE_COUNTS: Record<QuizGenType, number> = {
  MC: 5,
  FIB: 0,
  Matching: 0,
  Ordering: 0,
  MA: 0,
};

const blankQuestion = (): QuizQuestion => ({
  id: crypto.randomUUID(),
  timeLimit: 0,
  text: '',
  type: 'MC',
  correctAnswer: '',
  incorrectAnswers: ['', ''],
});

interface UseQuizEditorStateProps {
  quiz: QuizData | null;
  inheritedTargets?: QuestionTargetTag[];
  aiTimeLimits?: boolean;
}

export interface QuizEditorController {
  title: string;
  setTitle: (next: string) => void;
  questions: QuizQuestion[];
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  selectedQuestion: QuizQuestion | null;
  selectedIndex: number;
  updateQuestion: (id: string, updates: Partial<QuizQuestion>) => void;
  addQuestion: () => void;
  deleteQuestion: (id: string) => void;
  duplicateQuestion: (id: string) => void;
  addPart: (id: string) => void;
  unlinkQuestionPart: (id: string) => void;
  reorderQuestions: (next: QuizQuestion[]) => void;
  bankSlots: QuizBankSlot[];
  order: QuizOrderEntry[];
  selectedSlot: QuizBankSlot | null;
  addBankSlot: (slot: QuizBankSlot) => void;
  updateBankSlot: (id: string, patch: Partial<QuizBankSlot>) => void;
  removeBankSlot: (id: string) => void;
  reorderEntries: (next: QuizOrderEntry[], movedId?: string) => void;
  sections: QuizSection[];
  originalSections: QuizSection[];
  addSection: () => void;
  updateSection: (id: string, patch: Partial<QuizSection>) => void;
  removeSection: (id: string) => void;
  insertQuestions: (questions: QuizQuestion[], stimuli: QuizStimulus[]) => void;
  checkedIds: ReadonlySet<string>;
  toggleChecked: (id: string, range?: boolean) => void;
  setAllChecked: (checked: boolean) => void;
  deleteChecked: () => void;
  applyTargets: (
    ids: readonly string[],
    targets: QuestionTargetTag[],
    mode: 'add' | 'replace'
  ) => void;
  language: string;
  setLanguage: (next: string) => void;
  stimuli: QuizStimulus[];
  addStimulus: (stimulus: QuizStimulus) => void;
  updateStimulus: (id: string, updates: Partial<QuizStimulus>) => void;
  deleteStimulus: (id: string) => void;
  toggleStimulusOnQuestion: (
    stimulusId: string,
    questionId: string,
    modified?: boolean | 'level2'
  ) => void;
  toggleStimulusOnSlot: (stimulusId: string, slotId: string) => void;
  setStimulusOnAllQuestions: (stimulusId: string, attached: boolean) => void;
  showAiPrompt: boolean;
  setShowAiPrompt: (next: boolean) => void;
  aiPrompt: string;
  setAiPrompt: (next: string) => void;
  aiTypeCounts: Record<QuizGenType, number>;
  setAiTypeCount: (type: QuizGenType, count: number) => void;
  aiTotalCount: number;
  aiGenerating: boolean;
  aiError: string | null;
  aiFileContext: string | null;
  aiFileName: string | null;
  setAiFile: (content: string | null, name: string | null) => void;
  aiFileExtracting: boolean;
  setAiFileExtracting: (next: boolean) => void;
  runAiGenerate: () => Promise<void>;
  error: string | null;
  setError: (e: string | null) => void;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  originalTitle: string;
  originalQuestions: QuizQuestion[];
  originalStimuli: QuizStimulus[];
  originalLanguage: string;
  originalBankSlots: QuizBankSlot[];
  originalOrder: QuizOrderEntry[];
}

export function useQuizEditorState({
  quiz,
  inheritedTargets,
  aiTimeLimits = false,
}: UseQuizEditorStateProps): QuizEditorController {
  const originalQuestions = useMemo(
    () => (quiz ? quiz.questions.map((q) => ({ ...q })) : []),
    [quiz]
  );
  const originalTitle = useMemo(() => quiz?.title ?? '', [quiz]);
  const originalStimuli = useMemo(
    () => (quiz?.stimuli ?? []).map((s) => ({ ...s })),
    [quiz]
  );

  const originalLanguage = quiz?.language ?? '';
  const originalBankSlots = useMemo(
    () => (quiz ? randomBankSlots(quiz).map((s) => ({ ...s })) : []),
    [quiz]
  );
  const originalOrder = useMemo(() => (quiz ? quizOrder(quiz) : []), [quiz]);
  const originalSections = useMemo(
    () => (quiz?.sections ?? []).map((s) => ({ ...s })),
    [quiz]
  );

  const [title, setTitle] = useState<string>(originalTitle);
  const [language, setLanguage] = useState<string>(originalLanguage);
  const [questions, setQuestions] = useReducer(
    questionsReducer,
    originalQuestions
  );
  const [stimuli, setStimuli] = useState<QuizStimulus[]>(originalStimuli);
  const [bankSlots, setBankSlots] = useState<QuizBankSlot[]>(originalBankSlots);
  const [order, setOrder] = useState<QuizOrderEntry[]>(originalOrder);
  const [sections, setSections] = useState<QuizSection[]>(originalSections);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    originalQuestions[0]?.id ?? null
  );

  const [showAiPrompt, setShowAiPrompt] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiTypeCounts, setAiTypeCounts] = useState<Record<QuizGenType, number>>(
    DEFAULT_AI_TYPE_COUNTS
  );
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiFileContext, setAiFileContext] = useState<string | null>(null);
  const [aiFileName, setAiFileName] = useState<string | null>(null);
  const [aiFileExtracting, setAiFileExtracting] = useState(false);

  const [prevQuizId, setPrevQuizId] = useState<string | null>(quiz?.id ?? null);
  if ((quiz?.id ?? null) !== prevQuizId) {
    setPrevQuizId(quiz?.id ?? null);
    setTitle(originalTitle);
    setLanguage(originalLanguage);
    setQuestions({ reset: originalQuestions });
    setStimuli(originalStimuli);
    setBankSlots(originalBankSlots);
    setOrder(originalOrder);
    setSections(originalSections);
    setError(null);
    setSaving(false);
    setSelectedId(originalQuestions[0]?.id ?? null);
    setShowAiPrompt(false);
    setAiPrompt('');
    setAiTypeCounts(DEFAULT_AI_TYPE_COUNTS);
    setAiGenerating(false);
    setAiError(null);
    setAiFileContext(null);
    setAiFileName(null);
    setAiFileExtracting(false);
  }

  const selectedQuestion = useMemo(
    () => questions.find((q) => q.id === selectedId) ?? null,
    [questions, selectedId]
  );

  const selectedIndex = useMemo(
    () => (selectedId ? questions.findIndex((q) => q.id === selectedId) : -1),
    [questions, selectedId]
  );

  const selectedSlot = useMemo(
    () => bankSlots.find((s) => s.id === selectedId) ?? null,
    [bankSlots, selectedId]
  );

  const updateQuestion = useCallback(
    (id: string, updates: Partial<QuizQuestion>) => {
      setQuestions((prev) =>
        prev.map((q) => {
          if (q.id !== id) return q;
          const next = { ...q, ...updates } as Record<string, unknown>;
          for (const [key, value] of Object.entries(updates)) {
            if (value === undefined) delete next[key];
          }
          if (
            q.optionExplanations &&
            !('optionExplanations' in updates) &&
            ('correctAnswer' in updates || 'incorrectAnswers' in updates)
          ) {
            const kept = rekeyOptionExplanations(
              q,
              next as unknown as QuizQuestion
            );
            if (kept) next.optionExplanations = kept;
            else delete next.optionExplanations;
          }
          return next as unknown as QuizQuestion;
        })
      );
    },
    []
  );

  const addQuestion = useCallback(() => {
    const q = blankQuestion();
    setQuestions((prev) => [...prev, q]);
    setOrder((prev) => [...prev, { kind: 'question', id: q.id }]);
    setSelectedId(q.id);
  }, []);

  const selectedIdRef = useRef(selectedId);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers
  selectedIdRef.current = selectedId;

  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const lastToggledRef = useRef<string | null>(null);
  const questionsRef = useRef(questions);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers
  questionsRef.current = questions;
  const orderRef = useRef(order);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers
  orderRef.current = order;

  const toggleChecked = useCallback((id: string, range?: boolean) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      const rows = orderRef.current
        .filter((e) => e.kind === 'question')
        .map((e) => e.id);
      const anchor = lastToggledRef.current;
      if (range && anchor && rows.includes(anchor)) {
        const [from, to] = [rows.indexOf(anchor), rows.indexOf(id)].sort(
          (x, y) => x - y
        );
        for (const qid of rows.slice(from, to + 1)) next.add(qid);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      lastToggledRef.current = id;
      return next;
    });
  }, []);

  const setAllChecked = useCallback((checked: boolean) => {
    setCheckedIds(
      checked ? new Set(questionsRef.current.map((q) => q.id)) : new Set()
    );
  }, []);

  const applyTargets = useCallback(
    (
      ids: readonly string[],
      targets: QuestionTargetTag[],
      mode: 'add' | 'replace'
    ) => {
      const idSet = new Set(ids);
      setQuestions((prev) =>
        prev.map((q) => {
          if (!idSet.has(q.id)) return q;
          const merged = mode === 'replace' ? [] : [...(q.targets ?? [])];
          for (const t of targets) {
            if (!merged.some((m) => m.id === t.id)) merged.push({ ...t });
          }
          if (merged.length === 0) {
            const { targets: _cleared, ...rest } = q;
            return rest;
          }
          return { ...q, targets: merged };
        })
      );
    },
    []
  );

  const deleteChecked = useCallback(() => {
    setQuestions((prev) =>
      dropLonePartGroups(prev.filter((q) => !checkedIds.has(q.id)))
    );
    const nextOrder = dropFromOrder(orderRef.current, checkedIds);
    setOrder(nextOrder);
    if (selectedIdRef.current && checkedIds.has(selectedIdRef.current)) {
      setSelectedId(nextOrder[0]?.id ?? null);
    }
    setCheckedIds(new Set());
  }, [checkedIds]);

  const deleteQuestion = useCallback((id: string) => {
    setCheckedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setQuestions((prev) => dropLonePartGroups(prev.filter((q) => q.id !== id)));
    if (selectedIdRef.current === id) {
      setSelectedId(nextSelectionAfterRemove(orderRef.current, id));
    }
    setOrder((prev) => dropFromOrder(prev, new Set([id])));
  }, []);

  const duplicateQuestion = useCallback((id: string) => {
    const source = questionsRef.current.find((q) => q.id === id);
    if (!source) return;
    const { sourceLabel: _label, ...rest } = withoutPartFields(
      structuredClone(source)
    );
    const copy: QuizQuestion = { ...rest, id: crypto.randomUUID() };
    const next = insertAfterParts(
      { questions: questionsRef.current, order: orderRef.current },
      id,
      copy
    );
    setQuestions(next.questions);
    setOrder(next.order);
    setSelectedId(copy.id);
  }, []);

  const addPart = useCallback((id: string) => {
    const part = blankQuestion();
    const next = addPartAfter(
      { questions: questionsRef.current, order: orderRef.current },
      id,
      part,
      crypto.randomUUID()
    );
    if (!next) return;
    setQuestions(next.questions);
    setOrder(next.order);
    setSelectedId(part.id);
  }, []);

  const unlinkQuestionPart = useCallback((id: string) => {
    const next = unlinkPart(
      { questions: questionsRef.current, order: orderRef.current },
      id
    );
    setQuestions(next.questions);
    setOrder(next.order);
  }, []);

  const reorderQuestions = useCallback((next: QuizQuestion[]) => {
    setQuestions(next);
    setOrder((prev) => {
      let i = 0;
      return prev.map((e) =>
        e.kind === 'question'
          ? { kind: 'question' as const, id: next[i++].id }
          : e
      );
    });
  }, []);

  const reorderEntries = useCallback(
    (requested: QuizOrderEntry[], movedId?: string) => {
      const next = orderKeepingParts(
        orderRef.current,
        requested,
        movedId,
        questionsRef.current
      );
      setOrder(next);
      setQuestions((prev) => questionsInOrder(prev, next));
    },
    []
  );

  const insertQuestions = useCallback(
    (inserted: QuizQuestion[], insertedStimuli: QuizStimulus[]) => {
      if (inserted.length === 0) return;
      setQuestions((prev) => [...prev, ...inserted]);
      setOrder((prev) => [
        ...prev,
        ...inserted.map((q) => ({ kind: 'question' as const, id: q.id })),
      ]);
      if (insertedStimuli.length > 0) {
        setStimuli((prev) => {
          const have = new Set(prev.map((s) => s.id));
          const fresh = insertedStimuli.filter((s) => !have.has(s.id));
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
      }
      setSelectedId(inserted[0].id);
    },
    []
  );

  const addBankSlot = useCallback((slot: QuizBankSlot) => {
    setBankSlots((prev) => [...prev, slot]);
    setOrder((prev) => [...prev, { kind: 'slot', id: slot.id }]);
    setSelectedId(slot.id);
  }, []);

  const updateBankSlot = useCallback(
    (id: string, patch: Partial<QuizBankSlot>) => {
      setBankSlots((prev) =>
        prev.map((s) => {
          if (s.id !== id) return s;
          const next = { ...s, ...patch } as Record<string, unknown>;
          for (const [key, value] of Object.entries(patch)) {
            if (value === undefined) delete next[key];
          }
          return next as unknown as QuizBankSlot;
        })
      );
    },
    []
  );

  const removeBankSlot = useCallback((id: string) => {
    setBankSlots((prev) => prev.filter((s) => s.id !== id));
    if (selectedIdRef.current === id) {
      setSelectedId(nextSelectionAfterRemove(orderRef.current, id));
    }
    setOrder((prev) => dropFromOrder(prev, new Set([id])));
  }, []);

  const addSection = useCallback(() => {
    const section: QuizSection = {
      id: crypto.randomUUID(),
      title: 'New section',
    };
    setSections((prev) => [...prev, section]);
    setOrder((prev) => {
      const at = sectionInsertIndex(
        prev,
        questionsRef.current,
        selectedIdRef.current
      );
      const entry = { kind: 'section' as const, id: section.id };
      return at === -1
        ? [...prev, entry]
        : [...prev.slice(0, at), entry, ...prev.slice(at)];
    });
  }, []);

  const updateSection = useCallback(
    (id: string, patch: Partial<QuizSection>) => {
      setSections((prev) =>
        prev.map((s) => {
          if (s.id !== id) return s;
          const next = { ...s, ...patch } as Record<string, unknown>;
          for (const [key, value] of Object.entries(patch)) {
            if (value === undefined) delete next[key];
          }
          return next as unknown as QuizSection;
        })
      );
    },
    []
  );

  const removeSection = useCallback((id: string) => {
    setSections((prev) => prev.filter((s) => s.id !== id));
    setOrder((prev) => dropFromOrder(prev, new Set([id])));
  }, []);

  const addStimulus = useCallback((stimulus: QuizStimulus) => {
    setStimuli((prev) => [...prev, stimulus]);
  }, []);

  const stimuliRef = useRef(stimuli);
  useLayoutEffect(() => {
    stimuliRef.current = stimuli;
  }, [stimuli]);
  const quotedRef = useRef(new Map<string, QuotedMemory>());

  const updateStimulus = useCallback(
    (id: string, updates: Partial<QuizStimulus>) => {
      const before = stimuliRef.current.find((s) => s.id === id)?.passage;
      if (before && 'passage' in updates) {
        const next = followPassageRefs(
          questionsRef.current,
          id,
          before,
          updates.passage,
          quotedRef.current
        );
        if (next.some((q, i) => q !== questionsRef.current[i]))
          setQuestions(next);
        questionsRef.current = next;
        stimuliRef.current = stimuliRef.current.map((s) =>
          s.id === id ? { ...s, ...updates } : s
        );
      }
      setStimuli((prev) =>
        prev.map((s) => (s.id === id ? { ...s, ...updates } : s))
      );
    },
    []
  );

  const deleteStimulus = useCallback((id: string) => {
    setStimuli((prev) => prev.filter((s) => s.id !== id));
    setQuestions((qs) =>
      qs.map((q) => {
        let out = withoutPassageRef(q, id);
        for (const key of ['stimulusIds', 'modifiedStimulusIds'] as const) {
          const ids = q[key];
          if (!ids?.includes(id)) continue;
          const kept = ids.filter((sid) => sid !== id);
          out = { ...out, [key]: kept.length > 0 ? kept : undefined };
        }
        const level2 = q.modifiedLevel2?.stimulusIds;
        if (out.modifiedLevel2 && level2?.includes(id)) {
          const kept = level2.filter((sid) => sid !== id);
          out = {
            ...out,
            modifiedLevel2: {
              ...out.modifiedLevel2,
              stimulusIds: kept.length > 0 ? kept : undefined,
            },
          };
        }
        return out;
      })
    );
    setBankSlots((slots) =>
      slots.map((slot) => withSlotStimulus(slot, id, false))
    );
  }, []);

  const toggleStimulusOnSlot = useCallback(
    (stimulusId: string, slotId: string) => {
      setBankSlots((prev) =>
        prev.map((slot) =>
          slot.id === slotId
            ? withSlotStimulus(
                slot,
                stimulusId,
                !(slot.stimulusIds ?? []).includes(stimulusId)
              )
            : slot
        )
      );
    },
    []
  );

  const toggleStimulusOnQuestion = useCallback(
    (
      stimulusId: string,
      questionId: string,
      modified: boolean | 'level2' = false
    ) => {
      const key = modified ? 'modifiedStimulusIds' : 'stimulusIds';
      setQuestions((prev) =>
        prev.map((q) => {
          if (q.id !== questionId) return q;
          if (modified === 'level2') {
            const current = q.modifiedLevel2?.stimulusIds ?? [];
            const nextIds = current.includes(stimulusId)
              ? current.filter((sid) => sid !== stimulusId)
              : [...current, stimulusId];
            return {
              ...q,
              modifiedLevel2: {
                ...q.modifiedLevel2,
                stimulusIds: nextIds.length > 0 ? nextIds : undefined,
              },
            };
          }
          const current = q[key] ?? [];
          const attached = current.includes(stimulusId);
          const nextIds = attached
            ? current.filter((sid) => sid !== stimulusId)
            : [...current, stimulusId];
          return {
            ...(attached && !modified ? withoutPassageRef(q, stimulusId) : q),
            [key]: nextIds.length > 0 ? nextIds : undefined,
          };
        })
      );
    },
    []
  );

  const setStimulusOnAllQuestions = useCallback(
    (stimulusId: string, attached: boolean) => {
      setQuestions((prev) =>
        prev.map((q) => {
          const current = q.stimulusIds ?? [];
          const has = current.includes(stimulusId);
          const modified = q.modifiedStimulusIds;
          const nextModified =
            modified?.length && attached !== modified.includes(stimulusId)
              ? attached
                ? [...modified, stimulusId]
                : modified.filter((sid) => sid !== stimulusId)
              : modified;
          const level2 = q.modifiedLevel2?.stimulusIds;
          const nextLevel2 =
            level2?.length && attached !== level2.includes(stimulusId)
              ? attached
                ? [...level2, stimulusId]
                : level2.filter((sid) => sid !== stimulusId)
              : level2;
          if (
            attached === has &&
            nextModified === modified &&
            nextLevel2 === level2
          )
            return q;
          const nextIds = attached
            ? has
              ? current
              : [...current, stimulusId]
            : current.filter((sid) => sid !== stimulusId);
          return {
            ...(attached ? q : withoutPassageRef(q, stimulusId)),
            stimulusIds: nextIds.length > 0 ? nextIds : undefined,
            ...(modified
              ? {
                  modifiedStimulusIds: nextModified?.length
                    ? nextModified
                    : undefined,
                }
              : {}),
            ...(q.modifiedLevel2 && level2
              ? {
                  modifiedLevel2: {
                    ...q.modifiedLevel2,
                    stimulusIds: nextLevel2?.length ? nextLevel2 : undefined,
                  },
                }
              : {}),
          };
        })
      );
      setBankSlots((prev) =>
        prev.map((slot) => withSlotStimulus(slot, stimulusId, attached))
      );
    },
    []
  );

  const setAiFile = useCallback(
    (content: string | null, name: string | null) => {
      setAiFileContext(content);
      setAiFileName(name);
    },
    []
  );

  const aiTotalCount = useMemo(
    () =>
      aiTypeCounts.MC +
      aiTypeCounts.FIB +
      aiTypeCounts.Matching +
      aiTypeCounts.Ordering +
      aiTypeCounts.MA,
    [aiTypeCounts]
  );

  const setAiTypeCount = useCallback((type: QuizGenType, count: number) => {
    const clean = Math.max(
      0,
      Math.min(15, Number.isFinite(count) ? Math.floor(count) : 0)
    );
    setAiTypeCounts((prev) => ({ ...prev, [type]: clean }));
  }, []);

  const runAiGenerate = useCallback(async () => {
    if (!aiPrompt.trim()) return;
    if (aiTotalCount <= 0) {
      setAiError('Pick at least one question to generate.');
      return;
    }
    setAiGenerating(true);
    setAiError(null);
    const fullPrompt = buildPromptWithFileContext(
      aiPrompt,
      aiFileContext,
      aiFileName
    );
    const typeCounts: QuizTypeCounts = {
      MC: aiTypeCounts.MC,
      FIB: aiTypeCounts.FIB,
      Matching: aiTypeCounts.Matching,
      Ordering: aiTypeCounts.Ordering,
      ...(aiTypeCounts.MA > 0 ? { MA: aiTypeCounts.MA } : {}),
    };
    let result: Awaited<ReturnType<typeof generateQuiz>>;
    try {
      result = await generateQuiz(fullPrompt, typeCounts);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Failed to generate quiz. Please try again.'
      );
      setAiGenerating(false);
      return;
    }
    try {
      if (!result || !Array.isArray(result.questions)) {
        throw new Error('AI returned an unexpected response shape.');
      }
      const validTypes: QuizQuestionType[] = [
        'MC',
        'FIB',
        'Matching',
        'Ordering',
        'MA',
      ];
      const generated: QuizQuestion[] = result.questions.map(
        (q: GeneratedQuestion) => {
          const type = validTypes.includes((q.type ?? 'MC') as QuizQuestionType)
            ? ((q.type as QuizQuestionType) ?? 'MC')
            : 'MC';
          const targets = mergeTargets(undefined, inheritedTargets);
          return {
            id: crypto.randomUUID(),
            text: q.text,
            timeLimit: aiTimeLimits ? (q.timeLimit ?? 30) : 0,
            type,
            correctAnswer: q.correctAnswer ?? '',
            incorrectAnswers:
              type === 'MC' || type === 'MA' ? (q.incorrectAnswers ?? []) : [],
            ...(targets ? { targets } : {}),
          };
        }
      );
      if (!title.trim() && result.title) setTitle(result.title);
      setQuestions((prev) => [...prev, ...generated]);
      setOrder((prev) => [
        ...prev,
        ...generated.map((q) => ({ kind: 'question' as const, id: q.id })),
      ]);
      if (generated[0]) setSelectedId(generated[0].id);
      setShowAiPrompt(false);
      setAiPrompt('');
      setAiFileContext(null);
      setAiFileName(null);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? `Could not parse AI response: ${err.message}`
          : 'Could not parse AI response.'
      );
    } finally {
      setAiGenerating(false);
    }
  }, [
    aiPrompt,
    aiFileContext,
    aiFileName,
    aiTypeCounts,
    aiTotalCount,
    title,
    inheritedTargets,
    aiTimeLimits,
  ]);

  return {
    title,
    setTitle,
    questions,
    selectedId,
    setSelectedId,
    selectedQuestion,
    selectedIndex,
    updateQuestion,
    addQuestion,
    deleteQuestion,
    duplicateQuestion,
    addPart,
    unlinkQuestionPart,
    reorderQuestions,
    bankSlots,
    order,
    selectedSlot,
    addBankSlot,
    updateBankSlot,
    removeBankSlot,
    reorderEntries,
    sections,
    originalSections,
    addSection,
    updateSection,
    removeSection,
    insertQuestions,
    checkedIds,
    toggleChecked,
    setAllChecked,
    deleteChecked,
    applyTargets,
    language,
    setLanguage,
    stimuli,
    addStimulus,
    updateStimulus,
    deleteStimulus,
    toggleStimulusOnQuestion,
    toggleStimulusOnSlot,
    setStimulusOnAllQuestions,
    showAiPrompt,
    setShowAiPrompt,
    aiPrompt,
    setAiPrompt,
    aiTypeCounts,
    setAiTypeCount,
    aiTotalCount,
    aiGenerating,
    aiError,
    aiFileContext,
    aiFileName,
    setAiFile,
    aiFileExtracting,
    setAiFileExtracting,
    runAiGenerate,
    error,
    setError,
    saving,
    setSaving,
    originalTitle,
    originalQuestions,
    originalStimuli,
    originalLanguage,
    originalBankSlots,
    originalOrder,
  };
}

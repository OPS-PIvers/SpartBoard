
import { plainPromptText } from '@/utils/promptMath';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { logError } from '@/utils/logError';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import type { LearningTargetList, QuestionTargetTag } from '@/types';
import { TargetPickerBody } from '@/components/quiz/targets/TargetPicker';
import { Spinner } from '@/components/common/Spinner';
import type { QuestionTagEditor } from '@/components/plc/teams/data/useQuizQuestionTags';
import {
  DEFAULT_MASTERY_CUTOFFS,
  addTargets,
  archiveTarget,
  setMasteryCutoffs,
} from '@/utils/learningTargets';
import { DataTable } from '@/components/plc/redesignMockup/charts/DataTable';
import {
  INPUT,
  META,
  SectionHead,
  TextLink,
} from '@/components/plc/redesignMockup/ui';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import type { TagQuestionSet } from '@/components/plc/teams/data/dataOverviewModel';

const COMPACT_QUESTIONS = 7;

export interface ManageTargetsModalProps {
  list: LearningTargetList | null;
  questionSets: TagQuestionSet[];
  onSave: (list: LearningTargetList) => Promise<void>;
  onClose: () => void;
  tagEditor?: QuestionTagEditor | null;
  selectedSetId: string | null;
  onSelectSet: (assessmentId: string) => void;
}

const EMPTY: LearningTargetList = { targets: [], updatedAt: 0 };

type ShownQuestion = ReturnType<typeof shownQuestions>[number];

const shownQuestions = (
  set: TagQuestionSet | null,
  editor: QuestionTagEditor | null
) =>
  (set?.questions ?? []).map((q) => {
    const tags = editor?.tagsOf.get(q.questionId);
    if (!tags) return { ...q, tags: null };
    return {
      ...q,
      tags,
      targetId: tags[0]?.id ?? null,
      targetIds: tags.map((tg) => tg.id),
    };
  });

interface OpenedPicker {
  assessmentId: string;
  questionId: string;
  tags: QuestionTargetTag[];
}

const pickerStillValid = (
  opened: OpenedPicker | null,
  set: TagQuestionSet | null,
  editor: QuestionTagEditor | null,
  questions: ShownQuestion[]
) =>
  editor &&
  opened &&
  opened.assessmentId === set?.assessmentId &&
  questions.some((q) => q.questionId === opened.questionId)
    ? { ...opened, plcId: editor.plcId }
    : null;

const usesUnsavedTarget = (
  tags: QuestionTargetTag[],
  draft: LearningTargetList,
  saved: LearningTargetList
) => {
  const drafted = new Set(draft.targets.map((tg) => tg.id));
  const stored = new Set(saved.targets.map((tg) => tg.id));
  return tags.some((tg) => drafted.has(tg.id) && !stored.has(tg.id));
};

const useCutoffInputs = (base: LearningTargetList) => {
  const [proficient, setProficient] = useState(
    String(
      base.masteryCutoffs?.proficient ?? DEFAULT_MASTERY_CUTOFFS.proficient
    )
  );
  const [approaching, setApproaching] = useState(
    String(
      base.masteryCutoffs?.approaching ?? DEFAULT_MASTERY_CUTOFFS.approaching
    )
  );
  return { proficient, setProficient, approaching, setApproaching };
};

const useAddTargetForm = (
  setDraft: React.Dispatch<React.SetStateAction<LearningTargetList>>,
  onError: () => void
) => {
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const add = () => {
    if (!label.trim()) return;
    try {
      setDraft((d) => addTargets(d, [{ code, label }]));
      setCode('');
      setLabel('');
      setAdding(false);
    } catch {
      onError();
    }
  };
  return { adding, setAdding, code, setCode, label, setLabel, add };
};

const useReturnToQuestion = (isPicking: boolean) => {
  const bodyRef = useRef<HTMLDivElement>(null);
  const rowButtons = useRef(new Map<string, HTMLButtonElement>());
  const returnTo = useRef<{ questionId: string; top: number } | null>(null);
  const rememberQuestion = (questionId: string) => {
    returnTo.current = {
      questionId,
      top: bodyRef.current?.parentElement?.scrollTop ?? 0,
    };
  };
  const registerRow = (questionId: string, el: HTMLButtonElement | null) => {
    if (el) rowButtons.current.set(questionId, el);
    else rowButtons.current.delete(questionId);
  };
  useLayoutEffect(() => {
    const back = returnTo.current;
    if (isPicking || !back) return;
    returnTo.current = null;
    rowButtons.current.get(back.questionId)?.focus({ preventScroll: true });
    const scroller = bodyRef.current?.parentElement;
    if (scroller) scroller.scrollTop = back.top;
  }, [isPicking]);
  return { bodyRef, rememberQuestion, registerRow };
};

interface ModalFooterProps {
  error: boolean;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
}

const ModalFooter: React.FC<ModalFooterProps> = ({
  error,
  saving,
  onSave,
  onCancel,
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-end gap-2">
      {error && (
        <span role="alert" className="mr-auto text-xs text-brand-red-primary">
          {t('learningTargets.saveFailed', { defaultValue: 'Save failed' })}
        </span>
      )}
      <Button
        variant="secondary"
        onClick={onCancel}
        {...tourAttr('teams.targets.cancel')}
      >
        {t('common.cancel', { defaultValue: 'Cancel' })}
      </Button>
      <Button
        onClick={onSave}
        disabled={saving}
        {...tourAttr('teams.targets.save')}
      >
        {t('common.save', { defaultValue: 'Save' })}
      </Button>
    </div>
  );
};

const AddTargetForm: React.FC<{
  form: ReturnType<typeof useAddTargetForm>;
}> = ({ form }) => {
  const { t } = useTranslation();
  return (
        <form
          className="mb-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            form.add();
          }}
        >
          <input
            value={form.code}
            onChange={(e) => form.setCode(e.target.value)}
            placeholder={t('learningTargets.codePlaceholder', {
              defaultValue: 'Code',
            })}
            aria-label={t('learningTargets.columns.code', {
              defaultValue: 'Code',
            })}
            {...tourAttr('teams.targets.code')}
            className={`${INPUT} w-28 py-1.5`}
          />
          <input
            value={form.label}
            onChange={(e) => form.setLabel(e.target.value)}
            placeholder={t('learningTargets.labelPlaceholder', {
              defaultValue: 'I can…',
            })}
            aria-label={t('learningTargets.columns.label', {
              defaultValue: 'Target',
            })}
            {...tourAttr('teams.targets.label')}
            className={`${INPUT} min-w-0 flex-1 py-1.5`}
          />
          <Button
            type="submit"
            size="sm"
            disabled={!form.label.trim()}
            {...tourAttr('teams.targets.add')}
          >
            {t('learningTargets.add', { defaultValue: 'Add' })}
          </Button>
        </form>
      );
};

interface TargetsTableProps {
  active: LearningTargetList['targets'];
  questions: ShownQuestion[];
  onArchive: (id: string) => void;
}

const TargetsTable: React.FC<TargetsTableProps> = ({
  active,
  questions,
  onArchive,
}) => {
  const { t } = useTranslation();
  const countFor = (id: string) =>
    questions.filter((q) => q.targetIds.includes(id)).length;
  return active.length === 0 ? (
        <p className="py-2 text-sm text-slate-500">
          {t('learningTargets.empty', {
            defaultValue: 'No learning targets yet.',
          })}
        </p>
      ) : (
        <DataTable
          head={[
            t('plcDataOverview.col.target', { defaultValue: 'Target' }),
            t('plcDataOverview.col.questions', { defaultValue: 'Questions' }),
            '',
          ]}
          rows={active.map((tg) => [
            <span key={tg.id}>
              {tg.code && <span className="font-bold">{tg.code}</span>}{' '}
              <span className="text-slate-500">{tg.label}</span>
            </span>,
            countFor(tg.id),
            <IconButton
              key="remove"
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label={t('plcDataOverview.removeTarget', {
                code: tg.code ?? tg.label,
                defaultValue: 'Remove {{code}}',
              })}
              size="sm"
              variant="danger"
              {...tourFieldAttr('teams.targets.archive', 'teams-data', tg.id)}
              onClick={() => onArchive(tg.id)}
            />,
          ])}
        />
      );
};

const CutoffFields: React.FC<{
  cutoffs: ReturnType<typeof useCutoffInputs>;
}> = ({ cutoffs }) => {
  const { t } = useTranslation();
  const { proficient, setProficient, approaching, setApproaching } = cutoffs;
  return (
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-200 pt-5">
        <SectionLabel as="span" size="xs" block={false}>
          {t('plcDataOverview.cutoffs', { defaultValue: 'Cutoffs' })}
        </SectionLabel>
        {(
          [
            [
              t('plcDataOverview.proficientAt', {
                defaultValue: 'Proficient at',
              }),
              proficient,
              setProficient,
            ],
            [
              t('plcDataOverview.approachingAt', {
                defaultValue: 'Approaching at',
              }),
              approaching,
              setApproaching,
            ],
          ] as const
        ).map(([text, value, onChange], i) => (
          <label
            key={text}
            className="flex items-center gap-2 text-sm text-slate-700"
          >
            {text}
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              {...tourFieldAttr(
                'teams.targets.cutoff',
                'teams-data',
                String(i)
              )}
              className={`${INPUT} w-20 py-1.5 tabular-nums`}
            />
            %
          </label>
        ))}
      </div>
  );
};

interface QuestionRowProps {
  question: ShownQuestion;
  number: number;
  saving: boolean;
  busy: boolean;
  failed: boolean;
  nameOf: (id: string | null) => string;
  onOpen: (questionId: string, tags: QuestionTargetTag[]) => void;
  registerRow: (questionId: string, el: HTMLButtonElement | null) => void;
}

const QuestionRow: React.FC<QuestionRowProps> = ({
  question: q,
  number,
  saving,
  busy,
  failed,
  nameOf,
  onOpen,
  registerRow,
}) => {
  const { t } = useTranslation();
  const tagsName = (tags: QuestionTargetTag[]) =>
    tags.length
      ? tags.map((tg) => tg.code ?? tg.label).join(', ')
      : nameOf(null);
  return (
    <li className="flex items-center gap-3 py-2">
                  <span className="w-8 shrink-0 text-sm font-bold tabular-nums text-slate-800">
                    Q{number}
                  </span>
                  <span className="min-w-0 flex-1 wrap-break-word text-sm text-slate-700">
                    {plainPromptText(q.text)}
                    {failed && (
                      <span
                        role="alert"
                        className="block text-xs text-brand-red-primary"
                      >
                        {t('learningTargets.saveFailed', {
                          defaultValue: 'Save failed',
                        })}
                      </span>
                    )}
                  </span>
                  {q.tags ? (
                    <Button
                      variant="outline"
                      size="sm"
                      textCase="sentence"
                      className="max-w-[45%] shrink-0 aria-disabled:opacity-50"
                      ref={(el) => registerRow(q.questionId, el)}
                      aria-haspopup="dialog"
                      aria-label={t('plcDataOverview.questionTargets', {
                        number,
                        targets: tagsName(q.tags),
                        defaultValue:
                          'Learning targets for Q{{number}}: {{targets}}',
                      })}
                      aria-busy={saving || undefined}
                      aria-disabled={busy || undefined}
                      onClick={() => {
                        if (!busy && q.tags) {
                          onOpen(q.questionId, q.tags);
                        }
                      }}
                      {...tourFieldAttr(
                        'teams.targets.question',
                        'teams-data',
                        q.questionId
                      )}
                    >
                      <span
                        className={`truncate ${q.tags.length ? '' : 'font-normal text-slate-500'}`}
                      >
                        {tagsName(q.tags)}
                      </span>
                      {saving ? (
                        <Spinner size="sm" />
                      ) : (
                        <ChevronDown
                          className="h-3.5 w-3.5 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                      )}
                    </Button>
                  ) : (
                    <span
                      className={`shrink-0 text-sm ${q.targetId ? 'font-semibold text-slate-800' : 'text-slate-500'}`}
                    >
                      {nameOf(q.targetId)}
                    </span>
                  )}
                </li>
  );
};

export const ManageTargetsModal: React.FC<ManageTargetsModalProps> = ({
  list,
  questionSets,
  onSave,
  onClose,
  tagEditor,
  selectedSetId,
  onSelectSet,
}) => {
  const { t } = useTranslation();
  const base = list ?? EMPTY;
  const [draft, setDraft] = useState<LearningTargetList>(base);
  const cutoffs = useCutoffInputs(base);
  const [showAll, setShowAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const addForm = useAddTargetForm(setDraft, () => setError(true));

  const active = draft.targets.filter((tg) => !tg.archived);
  const byId = useMemo(
    () => new Map(draft.targets.map((tg) => [tg.id, tg])),
    [draft.targets]
  );
  const [opened, setOpened] = useState<OpenedPicker | null>(null);
  const [savingTagId, setSavingTagId] = useState<string | null>(null);
  const [tagErrorId, setTagErrorId] = useState<string | null>(null);
  const set =
    questionSets.find((s) => s.assessmentId === selectedSetId) ??
    questionSets[0] ??
    null;
  const editor =
    tagEditor && tagEditor.groupId === set?.quizGroupId ? tagEditor : null;
  const questions = shownQuestions(set, editor);
  const picking = pickerStillValid(opened, set, editor, questions);

  const { bodyRef, rememberQuestion, registerRow } = useReturnToQuestion(
    picking !== null
  );
  const openPicker = (questionId: string, tags: QuestionTargetTag[]) => {
    rememberQuestion(questionId);
    if (set) {
      setOpened({ assessmentId: set.assessmentId, questionId, tags });
    }
  };

  const taggedCount = questions.filter((q) => q.targetIds.length).length;
  const nameOf = (id: string | null) => {
    if (!id)
      return t('plcDataOverview.noTarget', { defaultValue: 'No target' });
    const target = byId.get(id);
    return target?.code ?? target?.label ?? id;
  };

  const rowKey = (questionId: string) => `${set?.assessmentId}:${questionId}`;

  const saveTags = async (
    questionId: string,
    tags: QuestionTargetTag[],
    openedWith: QuestionTargetTag[]
  ) => {
    if (!editor) return;
    const key = rowKey(questionId);
    setOpened(null);
    setSavingTagId(key);
    setTagErrorId(null);
    try {
      if (usesUnsavedTarget(tags, draft, base)) await onSave(draft);
      await editor.save(questionId, tags, openedWith);
    } catch (err) {
      logError('ManageTargetsModal.saveTags', err, { questionId });
      setTagErrorId(key);
    } finally {
      setSavingTagId(null);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(false);
    try {
      const next = setMasteryCutoffs(draft, {
        proficient: Number(cutoffs.proficient),
        approaching: Number(cutoffs.approaching),
      });
      await onSave(next);
      onClose();
    } catch {
      setError(true);
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={picking ? () => setOpened(null) : onClose}
      title={t('plcDataOverview.learningTargets', {
        defaultValue: 'Learning targets',
      })}
      maxWidth="max-w-3xl"
      closeTourId="teams.targets.close"
      {...(picking
        ? {
            customHeader: <></>,
            className: 'h-[min(80vh,40rem)] overflow-hidden',
            contentClassName: '',
          }
        : {})}
      footer={
        picking ? undefined : (
          <ModalFooter
            error={error}
            saving={saving}
            onSave={() => void save()}
            onCancel={onClose}
          />
        )
      }
    >
      {picking ? (
        <TargetPickerBody
          draftList={{ plcId: picking.plcId, list: draft }}
          initial={picking.tags}
          onApply={(next) =>
            void saveTags(picking.questionId, next, picking.tags)
          }
          onClose={() => setOpened(null)}
        />
      ) : (
      <div ref={bodyRef}>
      <SectionHead
        title={t('plcDataOverview.targets', { defaultValue: 'Targets' })}
      >
        <Button
          variant="ghost"
          size="sm"
          icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          aria-expanded={addForm.adding}
          {...tourAttr('teams.targets.add-target')}
          onClick={() => addForm.setAdding((v) => !v)}
        >
          {t('learningTargets.addTarget', { defaultValue: 'Add target' })}
        </Button>
      </SectionHead>
      {addForm.adding && <AddTargetForm form={addForm} />}
      <TargetsTable
        active={active}
        questions={questions}
        onArchive={(id) => setDraft((d) => archiveTarget(d, id))}
      />

      <CutoffFields cutoffs={cutoffs} />

      {questionSets.length > 0 && (
        <div className="mt-6 border-t border-slate-200 pt-5">
          <SectionHead
            title={t('plcDataOverview.tagQuestions', {
              defaultValue: 'Tag questions',
            })}
          >
            <Select
              aria-label={t('plcDataOverview.col.assessment', {
                defaultValue: 'Assessment',
              })}
              value={set?.assessmentId ?? ''}
              anchor={tourAttr('teams.targets.assessment')}
              onChange={(v) => {
                setShowAll(false);
                setTagErrorId(null);
                onSelectSet(v);
              }}
              options={questionSets.map((s) => ({
                value: s.assessmentId,
                label: s.title,
              }))}
              look="quiet"
              size="sm"
            />
            <span className={META}>
              {t('plcDataOverview.taggedCount', {
                count: taggedCount,
                total: questions.length,
                defaultValue: '{{count}} of {{total}} tagged',
              })}
            </span>
          </SectionHead>
          {!editor && (
            <p className="mb-2 text-sm text-slate-500">
              {t('plcDataOverview.tagInEditor', {
                defaultValue:
                  'Add targets in the quiz editor, under Learning targets on each question.',
              })}
            </p>
          )}
          <ul className="divide-y divide-slate-100">
            {(showAll ? questions : questions.slice(0, COMPACT_QUESTIONS)).map(
              (q, i) => (
                <QuestionRow
                  key={q.questionId}
                  question={q}
                  number={i + 1}
                  saving={savingTagId === rowKey(q.questionId)}
                  busy={savingTagId !== null}
                  failed={tagErrorId === rowKey(q.questionId)}
                  nameOf={nameOf}
                  onOpen={openPicker}
                  registerRow={registerRow}
                />
              )
            )}
          </ul>
          {questions.length > COMPACT_QUESTIONS && (
            <TextLink
              className="mt-2"
              onClick={() => setShowAll((v) => !v)}
              {...tourAttr('teams.targets.show-all')}
            >
              {showAll
                ? t('plcDataOverview.showFewer', { defaultValue: 'Show fewer' })
                : t('plcDataOverview.showAllN', {
                    count: questions.length,
                    defaultValue: 'Show all {{count}}',
                  })}
            </TextLink>
          )}
        </div>
      )}
      </div>
      )}
    </Modal>
  );
};

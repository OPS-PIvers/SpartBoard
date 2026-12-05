/**
 * PlcTeammatePrintModal — pick a PLC teammate who is out, see what would print
 * for them, then print it (docs/plans/shipped/PLC_DELEGATED_PAPER_PRINTING.md §6).
 *
 * The browser never plans the batch: it sends selections and prints whatever
 * seat map the server hands back (D16), so a peer cannot point a seat at an
 * arbitrary student.
 */

import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudOff,
  Info,
  Loader2,
  Printer,
  UserRound,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { usePaperSheetStimulusImages } from '@/hooks/usePaperSheetStimulusImages';
import { usePaperTestStimulusFiles } from '@/hooks/usePaperTestStimulusFiles';
import {
  teammateTestPaper,
  isRecord,
  teammateBoxImages,
  teammateQuizStimuli,
} from '@/utils/paperTestStimuli';
import { useAuth } from '@/context/useAuth';
import type { PaperPageMap, Plc, PlcMember } from '@/types';
import { printPaperSheets } from '@/utils/paperSheetPrint';
import {
  PAPER_TEST_PACKET_STYLES,
  paperTestPacketCopies,
  type PaperTestQuestion,
} from '@/utils/paperTestPrint';
import { PAPER_HANDWRITTEN_FEATURE } from '@/utils/paperWritten';
import { logError } from '@/utils/logError';
import {
  buildPrintSelections,
  countSelectedSheets,
  createTeammatePaperBatch,
  useTeammatePrintContext,
  withdrawTeammatePaperBatch,
  type CreateTeammatePaperBatchResult,
  type TeammatePrintRoster,
} from '@/hooks/usePlcTeammatePrintContext';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { lastFirst } from '@/utils/studentName';
import { SegmentedControl } from '@/components/common/SegmentedControl';

const MAX_SPARES = 20;

interface PlcTeammatePrintModalProps {
  plc: Plc;
  plcQuizId: string;
  quizTitle: string;
  /** Teammates the caller may print for — the PLC's members minus themselves. */
  teammates: PlcMember[];
  /** Who shared the quiz — the person to ask about an unshared image (D6). */
  ownerName?: string;
  onClose: () => void;
  /** Test seam mirroring the self-print path. */
  print?: typeof printPaperSheets;
}

const bannerClass =
  'flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed';

/** Stem per written question, matched to the test paper by its printed number. */
function writtenTextsFor(
  pageMaps: readonly PaperPageMap[],
  testPaper: readonly PaperTestQuestion[]
): Record<string, string> {
  const byRow = new Map(
    testPaper.filter((q) => q.written).map((q) => [String(q.row), q.text])
  );
  const texts: Record<string, string> = {};
  for (const map of pageMaps) {
    for (const item of map.items) {
      const text = item.kind === 'written' ? byRow.get(item.label) : undefined;
      if (text) texts[item.questionId] = text;
    }
  }
  return texts;
}

const memberSort = (a: PlcMember, b: PlcMember): number =>
  (a.displayName || a.email).localeCompare(b.displayName || b.email);

export const PlcTeammatePrintModal: React.FC<PlcTeammatePrintModalProps> = ({
  plc,
  plcQuizId,
  quizTitle,
  teammates,
  ownerName,
  onClose,
  print = printPaperSheets,
}) => {
  const { t } = useTranslation();
  const { canAccessFeature } = useAuth();
  const writtenOn = canAccessFeature(PAPER_HANDWRITTEN_FEATURE);
  const [targetUid, setTargetUid] = useState<string | null>(null);
  const [selectedRosterIds, setSelectedRosterIds] = useState<Set<string>>(
    new Set()
  );
  const [excludedStudentIds, setExcludedStudentIds] = useState<Set<string>>(
    new Set()
  );
  const [expandedRosterId, setExpandedRosterId] = useState<string | null>(null);
  const [spareCount, setSpareCount] = useState(2);
  const [answersOnly, setAnswersOnly] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const [printed, setPrinted] = useState<CreateTeammatePaperBatchResult | null>(
    null
  );
  const [withdrawn, setWithdrawn] = useState(false);

  const { context, loading, error } = useTeammatePrintContext(
    plc.id,
    plcQuizId,
    targetUid
  );

  const sortedTeammates = useMemo(
    () => [...teammates].sort(memberSort),
    [teammates]
  );

  const rosters = context?.rosters ?? [];
  // Only the link-shared route can work here: `drive.file` gives this teacher
  // nothing on somebody else's upload (D6).
  const sheetStimuli = useMemo(
    () => context?.quiz.paperSheetStimuli ?? [],
    [context?.quiz.paperSheetStimuli]
  );
  const boxImages = useMemo(
    () => teammateBoxImages(context?.quiz),
    [context?.quiz]
  );
  const imageStimuli = useMemo(() => {
    const seen = new Set(sheetStimuli.map((s) => s.id));
    const out = [...sheetStimuli];
    for (const s of boxImages.values()) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
    }
    return out;
  }, [sheetStimuli, boxImages]);
  const sheetImages = usePaperSheetStimulusImages(imageStimuli, {
    publicOnly: true,
  });
  // The owner's question stimuli, fetched only through their shared links (D6).
  const quizStimuli = useMemo(
    () => teammateQuizStimuli(context?.quiz),
    [context?.quiz]
  );
  const testStimulusFiles = usePaperTestStimulusFiles(quizStimuli.stimuli, {
    publicOnly: true,
  });
  const failedNameList = sheetImages.failed
    .map((stimulus) => {
      if (stimulus.label) return `“${stimulus.label}”`;
      const index = (context?.quiz.questions ?? []).findIndex(
        (q) =>
          isRecord(q) &&
          typeof q.id === 'string' &&
          boxImages.get(q.id)?.id === stimulus.id
      );
      return index >= 0
        ? t('plcDashboard.teammatePrint.questionN', {
            defaultValue: 'Question {{n}}',
            n: index + 1,
          })
        : '';
    })
    .filter(Boolean);
  const failedStimulusNames = failedNameList.join(', ');
  const printableStimuli = sheetStimuli.filter(
    (stimulus) => stimulus.source !== 'image' || sheetImages.src[stimulus.id]
  );
  const sheetCount = countSelectedSheets(
    rosters,
    selectedRosterIds,
    excludedStudentIds
  );
  const totalSheetCount = sheetCount + spareCount;
  // Their copy is built on their own next sign-in when they have none and their
  // Drive is out of reach (D20), so nothing here waits on their account.
  const copyDeferred = !!context && !context.hasCopy && !context.driveReachable;
  const canPrint =
    !!context &&
    totalSheetCount > 0 &&
    !printing &&
    // A click that beat the image loads would drop every one of them silently.
    !sheetImages.loading &&
    !testStimulusFiles.loading;

  const backToPicker = () => {
    setAnswersOnly(false);
    setTargetUid(null);
    setSelectedRosterIds(new Set());
    setExcludedStudentIds(new Set());
    setExpandedRosterId(null);
    setSpareCount(2);
    setPrintError(null);
  };

  const toggleRoster = (roster: TeammatePrintRoster) => {
    setSelectedRosterIds((prev) => {
      const next = new Set(prev);
      if (next.has(roster.id)) next.delete(roster.id);
      else next.add(roster.id);
      return next;
    });
  };

  const toggleStudent = (studentId: string) => {
    setExcludedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const handlePrint = async () => {
    if (!context || !targetUid) return;
    setPrinting(true);
    setPrintError(null);
    // A box whose image the owner never shared keeps printing as lines.
    const writtenImages = Object.fromEntries(
      [...boxImages].flatMap(([id, image]) => {
        const src = sheetImages.src[image.id];
        return src ? [[id, src]] : [];
      })
    );
    let result: CreateTeammatePaperBatchResult;
    try {
      result = await createTeammatePaperBatch({
        plcId: plc.id,
        targetUid,
        plcQuizId,
        selections: buildPrintSelections(
          rosters,
          selectedRosterIds,
          excludedStudentIds
        ),
        spareCount,
        written: writtenOn,
        groups: true,
        ...(answersOnly ? { answersOnly: true } : {}),
        ...(Object.keys(writtenImages).length > 0
          ? { boxImageQuestionIds: Object.keys(writtenImages) }
          : {}),
      });
    } catch (err) {
      logError('PlcTeammatePrintModal.create', err, {
        plcId: plc.id,
        plcQuizId,
      });
      setPrintError(
        err instanceof Error
          ? err.message
          : t('plcDashboard.teammatePrint.printFailed', {
              defaultValue: 'Could not print those response sheets.',
            })
      );
      setPrinting(false);
      return;
    }
    // The batch is recorded before the paper exists, so a failed print leaves a
    // stack to take back rather than sheets nothing can import.
    setPrinted(result);
    setPrinting(false);
    try {
      print({
        batchId: result.batch.id,
        quizTitle: result.quizTitle,
        questionCount: result.batch.questionCount,
        choiceCount: result.batch.choiceCount,
        ...(result.batch.columnsPerPage
          ? { columnsPerPage: result.batch.columnsPerPage }
          : {}),
        ...(result.batch.pageMaps
          ? {
              pageMaps: result.batch.pageMaps,
              ...(answersOnly
                ? {}
                : {
                    writtenTexts: writtenTextsFor(
                      result.batch.pageMaps,
                      result.testPaper
                    ),
                  }),
              ...(result.blankAnswers
                ? { blankAnswers: result.blankAnswers }
                : {}),
              ...(result.rubrics ? { rubrics: result.rubrics } : {}),
              ...(Object.keys(writtenImages).length > 0
                ? { writtenImages }
                : {}),
            }
          : {}),
        // An image the owner never shared is left out rather than blocking the
        // print: the page keeps its layout and the banner says what is missing.
        ...(printableStimuli.length > 0
          ? {
              sheetStimuli: printableStimuli,
              stimulusImageSrc: sheetImages.src,
            }
          : {}),
        // Each packet opens with the test paper, lettered to match its sheet.
        ...(answersOnly
          ? {}
          : {
              testPaper: paperTestPacketCopies({
                quizTitle: result.quizTitle,
                ...teammateTestPaper(
                  result.testPaper,
                  quizStimuli,
                  testStimulusFiles.files
                ),
              })[0],
              testPaperStyles: PAPER_TEST_PACKET_STYLES,
            }),
        sheets: result.sheets,
        printedForTeacherName: result.printedForTeacherName,
      });
    } catch (err) {
      setPrintError(
        err instanceof Error
          ? err.message
          : t('plcDashboard.teammatePrint.printFailed', {
              defaultValue: 'Could not print those response sheets.',
            })
      );
    }
  };

  const handleWithdraw = async () => {
    if (!printed || !targetUid) return;
    setPrinting(true);
    try {
      await withdrawTeammatePaperBatch({
        plcId: plc.id,
        targetUid,
        plcQuizId,
        batchId: printed.batch.id,
      });
      setWithdrawn(true);
      setPrintError(null);
    } catch (err) {
      logError('PlcTeammatePrintModal.withdraw', err, {
        plcId: plc.id,
        plcQuizId,
      });
      setPrintError(
        err instanceof Error
          ? err.message
          : t('plcDashboard.teammatePrint.withdrawFailed', {
              defaultValue: 'Could not remove that print run.',
            })
      );
    } finally {
      setPrinting(false);
    }
  };

  const picker = (
    <div className="flex flex-col gap-3 py-4">
      <p className="text-sm text-slate-600">
        {t('plcDashboard.teammatePrint.pickerPrompt', {
          defaultValue:
            'Whose classes are these for? They will see that you printed them.',
        })}
      </p>
      {sortedTeammates.length === 0 ? (
        <p className="text-sm text-slate-500">
          {t('plcDashboard.teammatePrint.groupNoTeammates', {
            defaultValue: 'This team has no other members yet.',
          })}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sortedTeammates.map((m, rowIndex) => (
            <li key={m.uid}>
              <button
                {...tourFieldAttr(
                  'plc-print.teammate',
                  'plc',
                  `row-${rowIndex + 1}`
                )}
                type="button"
                onClick={() => setTargetUid(m.uid)}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition-colors hover:border-brand-blue-light focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-blue-primary/10">
                  <UserRound
                    className="h-4 w-4 text-brand-blue-primary"
                    aria-hidden="true"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-slate-800">
                    {m.displayName || m.email}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {m.email}
                  </span>
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-slate-400"
                  aria-hidden="true"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const banners = context ? (
    <div className="flex flex-col gap-2">
      {copyDeferred && (
        <p
          className={`${bannerClass} border-slate-200 bg-slate-50 text-slate-600`}
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t('plcDashboard.teammatePrint.copyDeferred', {
              defaultValue:
                'This assessment goes into {{name}}’s library the next time they open SpartBoard.',
              name: context.targetName,
            })}
          </span>
        </p>
      )}
      {!context.driveReachable && (
        <p
          className={`${bannerClass} border-amber-200 bg-amber-50 text-amber-800`}
        >
          <CloudOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t('plcDashboard.teammatePrint.noDrive', {
              defaultValue:
                'Can’t reach {{name}}’s Google Drive, so sheets print without student names.',
              name: context.targetName,
            })}
          </span>
        </p>
      )}
      {context.driveReachable && context.contentSource === 'synced-group' && (
        <p
          className={`${bannerClass} border-slate-200 bg-slate-50 text-slate-600`}
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t('plcDashboard.teammatePrint.fromGroup', {
              defaultValue:
                'Uses the PLC’s shared copy. If {{name}} edited theirs, the sheets may not match.',
              name: context.targetName,
            })}
          </span>
        </p>
      )}
      {sheetImages.failed.length > 0 && (
        <p
          className={`${bannerClass} border-amber-200 bg-amber-50 text-amber-800`}
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            {failedNameList.length === 0
              ? ownerName
                ? t('plcDashboard.teammatePrint.stimuliNotSharedUnnamed', {
                    defaultValue_one:
                      'A picture isn’t shared with the PLC. It won’t print. Ask {{owner}} to share it from Print response sheets.',
                    defaultValue_other:
                      'Some pictures aren’t shared with the PLC. They won’t print. Ask {{owner}} to share them from Print response sheets.',
                    count: sheetImages.failed.length,
                    owner: ownerName,
                  })
                : t(
                    'plcDashboard.teammatePrint.stimuliNotSharedUnnamedNoOwner',
                    {
                      defaultValue_one:
                        'A picture isn’t shared with the PLC. It won’t print. Whoever added it can share it from Print response sheets.',
                      defaultValue_other:
                        'Some pictures aren’t shared with the PLC. They won’t print. Whoever added them can share them from Print response sheets.',
                      count: sheetImages.failed.length,
                    }
                  )
              : ownerName
                ? t('plcDashboard.teammatePrint.stimuliNotShared', {
                    defaultValue_one:
                      'This picture isn’t shared with the PLC: {{images}}. It won’t print. Ask {{owner}} to share it from Print response sheets.',
                    defaultValue_other:
                      'These pictures aren’t shared with the PLC: {{images}}. They won’t print. Ask {{owner}} to share them from Print response sheets.',
                    count: sheetImages.failed.length,
                    images: failedStimulusNames,
                    owner: ownerName,
                  })
                : t('plcDashboard.teammatePrint.stimuliNotSharedNoOwner', {
                    defaultValue_one:
                      'This picture isn’t shared with the PLC: {{images}}. It won’t print. Whoever added it can share it from Print response sheets.',
                    defaultValue_other:
                      'These pictures aren’t shared with the PLC: {{images}}. They won’t print. Whoever added them can share them from Print response sheets.',
                    count: sheetImages.failed.length,
                    images: failedStimulusNames,
                  })}
          </span>
        </p>
      )}
      {context.existingBatches.length > 0 && (
        <p
          className={`${bannerClass} border-amber-200 bg-amber-50 text-amber-800`}
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            {t('plcDashboard.teammatePrint.alreadyPrinted', {
              defaultValue:
                '{{name}} already has {{count}} stack(s) for this assessment. Printing again gives each student a second sheet.',
              count: context.existingBatches.length,
              name: context.targetName,
            })}
          </span>
        </p>
      )}
    </div>
  ) : null;

  const rosterList = (
    <ul className="flex flex-col gap-2">
      {rosters.map((roster, rowIndex) => {
        const selected = selectedRosterIds.has(roster.id);
        const expanded = expandedRosterId === roster.id;
        const namesUnavailable = roster.students.length === 0;
        const count = namesUnavailable
          ? roster.studentCount
          : roster.students.filter((s) => !excludedStudentIds.has(s.id)).length;
        return (
          <li
            key={roster.id}
            className="rounded-xl border border-slate-200 bg-white"
          >
            <div className="flex items-center gap-3 px-3 py-2.5">
              <input
                {...tourFieldAttr(
                  'plc-print.roster-checkbox',
                  'plc',
                  `row-${rowIndex + 1}`
                )}
                type="checkbox"
                checked={selected}
                onChange={() => toggleRoster(roster)}
                aria-label={roster.name}
                className="h-4 w-4 shrink-0 rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary/40"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-slate-800">
                  {roster.name}
                </span>
                <span className="block text-xs text-slate-500">
                  {namesUnavailable
                    ? t('plcDashboard.teammatePrint.unnamedSheets', {
                        defaultValue: '{{count}} unnamed sheets',
                        count,
                      })
                    : t('plcDashboard.teammatePrint.studentCount', {
                        defaultValue: '{{count}} students',
                        count,
                      })}
                </span>
              </span>
              {!namesUnavailable && (
                <button
                  {...tourFieldAttr(
                    'plc-print.roster-expand',
                    'plc',
                    `row-${rowIndex + 1}`
                  )}
                  type="button"
                  onClick={() =>
                    setExpandedRosterId(expanded ? null : roster.id)
                  }
                  aria-expanded={expanded}
                  className="shrink-0 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40"
                >
                  {expanded ? (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span className="sr-only">
                    {t('plcDashboard.teammatePrint.toggleStudents', {
                      defaultValue: 'Show students in {{roster}}',
                      roster: roster.name,
                    })}
                  </span>
                </button>
              )}
            </div>
            {expanded && (
              <ul className="border-t border-slate-100 px-3 py-2">
                {roster.students.map((student, studentIndex) => (
                  <li key={student.id}>
                    <label className="flex items-center gap-2 py-1 text-sm text-slate-700">
                      <input
                        {...tourFieldAttr(
                          'plc-print.student-checkbox',
                          'plc',
                          `row-${rowIndex + 1}-item-${studentIndex + 1}`
                        )}
                        type="checkbox"
                        checked={!excludedStudentIds.has(student.id)}
                        onChange={() => toggleStudent(student.id)}
                        className="h-4 w-4 rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary/40"
                      />
                      {lastFirst(student)}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );

  const preview = (
    <div className="flex flex-col gap-4 py-4">
      {loading && (
        <p className="flex items-center gap-2 py-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {t('plcDashboard.teammatePrint.loading', {
            defaultValue: 'Loading their classes…',
          })}
        </p>
      )}
      {error && (
        <p
          className={`${bannerClass} border-brand-red-primary/30 bg-brand-red-primary/5 text-brand-red-dark`}
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{error}</span>
        </p>
      )}
      {context && (
        <>
          {banners}
          <div>
            <p className="text-xxs font-bold uppercase tracking-wider text-slate-500">
              {t('plcDashboard.teammatePrint.quizHeading', {
                defaultValue: 'Sheets for',
              })}
            </p>
            <p className="mt-0.5 text-sm font-bold text-slate-800">
              {context.quiz.title || quizTitle}
            </p>
            <p className="text-xs text-slate-500">
              {t('plcDashboard.teammatePrint.questionCount', {
                defaultValue: '{{count}} questions',
                count: context.quiz.questions.length,
              })}
            </p>
          </div>
          {rosters.length === 0 ? (
            <p className="text-sm text-slate-500">
              {t('plcDashboard.teammatePrint.noRosters', {
                defaultValue: '{{name}} has no classes set up yet.',
                name: context.targetName,
              })}
            </p>
          ) : (
            <div>
              <p className="mb-2 text-xxs font-bold uppercase tracking-wider text-slate-500">
                {t('plcDashboard.teammatePrint.classesHeading', {
                  defaultValue: 'Classes',
                })}
              </p>
              {rosterList}
            </div>
          )}
          <div className="flex flex-col gap-1">
            <span className="text-xxs font-bold uppercase tracking-wider text-slate-500">
              {t('plcDashboard.teammatePrint.printHeading', {
                defaultValue: 'Print',
              })}
            </span>
            <SegmentedControl
              role="radiogroup"
              ariaLabel={t('plcDashboard.teammatePrint.printHeading', {
                defaultValue: 'Print',
              })}
              fullWidth
              value={answersOnly ? 'sheet' : 'test'}
              onChange={(v) => setAnswersOnly(v === 'sheet')}
              anchor={tourAttr('plc-print.print-what')}
              options={[
                {
                  value: 'test',
                  label: t('plcDashboard.teammatePrint.wholeTest', {
                    defaultValue: 'Questions & Responses',
                  }),
                },
                {
                  value: 'sheet',
                  label: t('plcDashboard.teammatePrint.sheetOnly', {
                    defaultValue: 'Responses only',
                  }),
                },
              ]}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="teammate-print-spares"
              className="text-sm text-slate-700"
            >
              {t('plcDashboard.teammatePrint.spares', {
                defaultValue: 'Blank spare sheets',
              })}
              <span className="ml-1 text-xs text-slate-500">
                {t('plcDashboard.teammatePrint.sparesHint', {
                  defaultValue: 'for walk-ins and make-ups',
                })}
              </span>
            </label>
            <input
              {...tourAttr('plc-print.spares')}
              id="teammate-print-spares"
              type="number"
              min={0}
              max={MAX_SPARES}
              value={spareCount}
              onChange={(e) =>
                setSpareCount(
                  Math.max(0, Math.min(MAX_SPARES, Number(e.target.value) || 0))
                )
              }
              className="w-20 rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
            />
          </div>
          {printError && (
            <p
              className={`${bannerClass} border-brand-red-primary/30 bg-brand-red-primary/5 text-brand-red-dark`}
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{printError}</span>
            </p>
          )}
        </>
      )}
    </div>
  );

  const confirmation = printed ? (
    <div className="flex flex-col gap-3 py-4">
      <div className="flex items-start gap-3">
        <CheckCircle2
          className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
          aria-hidden="true"
        />
        <div>
          <p className="text-base font-bold text-slate-800">
            {withdrawn
              ? t('plcDashboard.teammatePrint.removed', {
                  defaultValue: 'That print run has been removed',
                })
              : t('plcDashboard.teammatePrint.sent', {
                  defaultValue: 'Response sheets sent to print',
                })}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {withdrawn
              ? t('plcDashboard.teammatePrint.removedBody', {
                  defaultValue: 'Those sheets can no longer be scanned.',
                  name: printed.printedForTeacherName,
                })
              : printed.batch.answersOnly
                ? t('plcDashboard.teammatePrint.sentSheetOnlyBody', {
                    defaultValue: 'Only the response sheets printed.',
                  })
                : t('plcDashboard.teammatePrint.sentBody', {
                    defaultValue: 'Each packet starts with the test paper.',
                    name: printed.printedForTeacherName,
                  })}
          </p>
        </div>
      </div>
      {printed.createdCopy && !withdrawn && (
        <p
          className={`${bannerClass} border-slate-200 bg-slate-50 text-slate-600`}
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t('plcDashboard.teammatePrint.copyCreated', {
              defaultValue: 'This assessment was added to {{name}}’s library.',
              name: printed.printedForTeacherName,
            })}
          </span>
        </p>
      )}
      {printed.pendingCopy && !withdrawn && (
        <p
          className={`${bannerClass} border-slate-200 bg-slate-50 text-slate-600`}
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t('plcDashboard.teammatePrint.copyPending', {
              defaultValue:
                'This assessment goes into {{name}}’s library the next time they open SpartBoard.',
              name: printed.printedForTeacherName,
            })}
          </span>
        </p>
      )}
      {printError && (
        <p
          className={`${bannerClass} border-brand-red-primary/30 bg-brand-red-primary/5 text-brand-red-dark`}
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{printError}</span>
        </p>
      )}
    </div>
  ) : null;

  const confirmationFooter = printed ? (
    <div className="flex items-center justify-between gap-3">
      {withdrawn ? (
        <span />
      ) : (
        <button
          {...tourAttr('plc-print.withdraw')}
          type="button"
          onClick={() => void handleWithdraw()}
          disabled={printing}
          className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40"
        >
          {t('plcDashboard.teammatePrint.withdraw', {
            defaultValue: 'Remove this stack',
          })}
        </button>
      )}
      <div className="flex items-center gap-2">
        <button
          {...tourAttr('plc-print.close')}
          type="button"
          onClick={onClose}
          className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100"
        >
          {t('plcDashboard.teammatePrint.done', { defaultValue: 'Done' })}
        </button>
      </div>
    </div>
  ) : null;

  const footer =
    targetUid === null ? null : (
      <div className="flex items-center justify-between gap-3">
        <button
          {...tourAttr('plc-print.back')}
          type="button"
          onClick={backToPicker}
          className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100"
        >
          {t('plcDashboard.teammatePrint.back', {
            defaultValue: 'Pick a different teacher',
          })}
        </button>
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-500">
            {t('plcDashboard.teammatePrint.sheetCount', {
              defaultValue: '{{count}} sheets',
              count: totalSheetCount,
            })}
          </span>
          <button
            {...tourAttr('plc-print.print')}
            type="button"
            onClick={() => void handlePrint()}
            disabled={!canPrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-blue-primary px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            {printing
              ? t('plcDashboard.teammatePrint.printing', {
                  defaultValue: 'Preparing…',
                })
              : t('plcDashboard.teammatePrint.print', {
                  defaultValue: 'Print',
                })}
          </button>
        </div>
      </div>
    );

  return (
    <Modal
      isOpen
      onClose={onClose}
      maxWidth="max-w-lg"
      title={t('plcDashboard.teammatePrint.title', {
        defaultValue: 'Print response sheets for a teammate',
      })}
      footer={printed ? confirmationFooter : footer}
    >
      {printed ? confirmation : targetUid === null ? picker : preview}
    </Modal>
  );
};

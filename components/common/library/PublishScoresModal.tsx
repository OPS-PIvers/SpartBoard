import React, { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, EyeOff, Gauge, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { tourAttr } from '@/config/tourAnchors';
import { handleRadioGroupKeyDown } from '@/components/common/radioGroupKeyNav';
import {
  ANSWERS_HELD_KEY,
  ANSWERS_HELD_TEXT,
  PUBLISH_LEVEL_OPTIONS,
  WRITTEN_RETURN_OPTIONS,
} from './publishScoreLevels';
import { ResultsProtectionFieldset } from './ResultsProtectionFieldset';
import {
  RESULTS_PROTECTION_DEFAULTS,
  type QuizScoreVisibility,
  type ResultsProtection,
  type WrittenReturnMode,
} from '@/types';
import { DEFAULT_WRITTEN_RETURN_MODE } from '@/utils/paperWritten';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';

export interface PublishWrittenReturnConfig {
  initialMode?: WrittenReturnMode;
  loadPendingCount?: () => Promise<number>;
}

export type PublishScoresVisibility = QuizScoreVisibility;

interface PublishScoresModalProps {
  assignmentTitle: string;
  currentVisibility: PublishScoresVisibility | undefined;
  suggestedVisibility?: PublishScoresVisibility;
  onClose: () => void;
  onConfirm: (
    visibility: PublishScoresVisibility,
    protection?: ResultsProtection,
    writtenReturnMode?: WrittenReturnMode
  ) => Promise<void> | void;
  showProtection?: boolean;
  initialProtection?: ResultsProtection;
  writtenReturn?: PublishWrittenReturnConfig;
  loadAnswersHeld?: () => Promise<boolean>;
}

const SPINNER = <Spinner size="sm" />;

export const PublishScoresModal: React.FC<PublishScoresModalProps> = ({
  assignmentTitle,
  currentVisibility,
  suggestedVisibility,
  onClose,
  onConfirm,
  showProtection = false,
  initialProtection,
  writtenReturn,
  loadAnswersHeld,
}) => {
  const { t } = useTranslation();
  const levelId = useId();
  const initial: PublishScoresVisibility =
    currentVisibility && currentVisibility !== 'none'
      ? currentVisibility
      : suggestedVisibility && suggestedVisibility !== 'none'
        ? suggestedVisibility
        : 'score-only';
  const [selected, setSelected] = useState<PublishScoresVisibility>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingUnpublish, setConfirmingUnpublish] = useState(false);
  const [protection, setProtection] = useState<ResultsProtection>(
    () => initialProtection ?? RESULTS_PROTECTION_DEFAULTS
  );
  const [writtenMode, setWrittenMode] = useState<WrittenReturnMode>(
    () => writtenReturn?.initialMode ?? DEFAULT_WRITTEN_RETURN_MODE
  );
  const [pendingTranscripts, setPendingTranscripts] = useState(0);
  const loadPendingCount = writtenReturn?.loadPendingCount;
  useEffect(() => {
    if (!loadPendingCount) return;
    let cancelled = false;
    loadPendingCount().then(
      (n) => {
        if (!cancelled) setPendingTranscripts(n);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, [loadPendingCount]);

  const [answersHeld, setAnswersHeld] = useState(false);
  useEffect(() => {
    if (!loadAnswersHeld) return;
    let cancelled = false;
    loadAnswersHeld().then(
      (held) => {
        if (!cancelled) setAnswersHeld(held);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, [loadAnswersHeld]);

  const isPublished =
    currentVisibility !== undefined && currentVisibility !== 'none';

  const handleConfirm = async (visibility: PublishScoresVisibility) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      if (showProtection) {
        if (writtenReturn) {
          await onConfirm(visibility, protection, writtenMode);
        } else {
          await onConfirm(visibility, protection);
        }
      } else if (writtenReturn) {
        await onConfirm(visibility, undefined, writtenMode);
      } else {
        await onConfirm(visibility);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={submitting ? () => undefined : onClose}
      ariaLabel="Publish scores to students"
      maxWidth="max-w-md"
      contentClassName=""
      customHeader={
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl">
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
              <Gauge className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Publish scores</h2>
              <p className="text-xs text-white/80 mt-0.5 truncate max-w-[20rem]">
                {assignmentTitle}
              </p>
            </div>
          </div>
          <IconButton
            icon={<X className="w-5 h-5" />}
            label="Close"
            variant="on-dark"
            size="xs"
            shape="square"
            className="shrink-0"
            onClick={onClose}
            disabled={submitting}
            {...tourAttr('publish-scores.close')}
          />
        </div>
      }
    >
      <div className="px-5 pb-5 pt-4 space-y-3">
        <div
          role="radiogroup"
          aria-label="Score visibility"
          className="space-y-2"
          onKeyDown={(e) => {
            if (submitting) return;
            const key =
              e.key === 'ArrowDown'
                ? 'ArrowRight'
                : e.key === 'ArrowUp'
                  ? 'ArrowLeft'
                  : e.key;
            handleRadioGroupKeyDown(
              { ...e, key, preventDefault: () => e.preventDefault() },
              PUBLISH_LEVEL_OPTIONS,
              (opt) => setSelected(opt.id)
            );
          }}
        >
          {PUBLISH_LEVEL_OPTIONS.map((opt) => {
            const isActive = selected === opt.id;
            const Icon = opt.Icon;
            const showsHeld =
              answersHeld && opt.id === 'score-responses-and-answers';
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={isActive}
                aria-labelledby={`${levelId}-${opt.id}`}
                aria-describedby={showsHeld ? `${levelId}-held` : undefined}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setSelected(opt.id)}
                disabled={submitting}
                {...tourAttr('publish-scores.level')}
                className={`w-full text-left rounded-xl border px-4 py-3 transition-all focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 disabled:opacity-50 ${
                  isActive
                    ? 'border-brand-blue-primary bg-brand-blue-lighter/30 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`shrink-0 w-9 h-9 rounded-lg flex items-center justify-center ${
                      isActive
                        ? 'bg-brand-blue-primary text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3
                      id={`${levelId}-${opt.id}`}
                      className="font-bold text-slate-900 text-sm"
                    >
                      {opt.title}
                    </h3>
                    {showsHeld && (
                      <p
                        id={`${levelId}-held`}
                        className="mt-0.5 text-xs text-slate-600"
                      >
                        {t(ANSWERS_HELD_KEY, {
                          defaultValue: ANSWERS_HELD_TEXT,
                        })}
                      </p>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {writtenReturn && (
          <fieldset className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 space-y-2">
            <SectionLabel
              as="legend"
              size="xs"
              tracking="wide"
              space="none"
              className="px-1"
            >
              Written answers
            </SectionLabel>
            <div
              role="radiogroup"
              aria-label="Written answers"
              className="grid grid-cols-3 gap-2"
              onKeyDown={(e) => {
                if (submitting) return;
                handleRadioGroupKeyDown(e, WRITTEN_RETURN_OPTIONS, (opt) =>
                  setWrittenMode(opt.id)
                );
              }}
            >
              {WRITTEN_RETURN_OPTIONS.map((opt) => {
                const isActive = writtenMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => setWrittenMode(opt.id)}
                    disabled={submitting}
                    {...tourAttr('publish-scores.written-mode')}
                    className={`rounded-lg border px-2 py-1.5 text-sm font-semibold transition-colors focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 disabled:opacity-50 ${
                      isActive
                        ? 'border-brand-blue-primary bg-brand-blue-lighter/30 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {opt.title}
                  </button>
                );
              })}
            </div>
            {pendingTranscripts > 0 && (
              <p
                role="status"
                className="flex items-start gap-1.5 text-xs text-amber-800"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {pendingTranscripts === 1
                  ? '1 answer still transcribing. It publishes as awaiting grade.'
                  : `${pendingTranscripts} answers still transcribing. They publish as awaiting grade.`}
              </p>
            )}
          </fieldset>
        )}

        {showProtection && (
          <ResultsProtectionFieldset
            value={protection}
            onChange={setProtection}
            disabled={submitting}
          />
        )}

        {confirmingUnpublish ? (
          <div className="pt-2 space-y-2" role="alert">
            <p className="text-sm text-slate-700">
              Students will no longer be able to see their scores or responses.
              You can republish anytime.
            </p>
            <div className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="outline"
                textCase="sentence"
                onClick={() => setConfirmingUnpublish(false)}
                disabled={submitting}
                {...tourAttr('publish-scores.unpublish-cancel')}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger-solid"
                textCase="sentence"
                onClick={() => void handleConfirm('none')}
                disabled={submitting}
                {...tourAttr('publish-scores.unpublish-confirm')}
                icon={submitting ? SPINNER : undefined}
              >
                Unpublish
              </Button>
            </div>
          </div>
        ) : (
          <div className="pt-2 flex flex-col-reverse sm:flex-row gap-2 sm:justify-between">
            {isPublished ? (
              <Button
                type="button"
                variant="outline"
                textCase="sentence"
                size="sm"
                onClick={() => setConfirmingUnpublish(true)}
                disabled={submitting}
                {...tourAttr('publish-scores.unpublish')}
                icon={<EyeOff className="w-4 h-4" aria-hidden />}
              >
                Unpublish
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                textCase="sentence"
                onClick={onClose}
                disabled={submitting}
                {...tourAttr('publish-scores.cancel')}
              >
                Cancel
              </Button>
              <Button
                type="button"
                textCase="sentence"
                onClick={() => void handleConfirm(selected)}
                disabled={submitting}
                {...tourAttr('publish-scores.confirm')}
                icon={submitting ? SPINNER : undefined}
              >
                {isPublished ? 'Update' : 'Publish'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

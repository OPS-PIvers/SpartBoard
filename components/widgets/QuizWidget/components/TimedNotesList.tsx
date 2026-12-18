import { Button } from '@/components/common/Button';
import { TextAreaField } from '@/components/common/TextField';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import type { Rubric, WrittenAnswerAnnotation } from '@/types';
import { formatTimecode } from '@/utils/mediaGrading';
import { tourFieldAttr } from '@/config/tourAnchors';
import { RubricStrandChips } from './RubricStrandChips';
import { toggleStrandTag } from '@/utils/rubricStrandTags';
import { CommentBankPicker, SaveToBankButton } from './CommentBankControls';
import { useCommentBankContext } from '@/hooks/useCommentBank';
import { bankTogglePatch, toggleBankTag } from '@/utils/commentBank';
import { IconButton } from '@/components/common/IconButton';

export interface TimedNotesListProps {
  annotations: WrittenAnswerAnnotation[];
  onChange: (next: WrittenAnswerAnnotation[]) => void;
  activeId: string | null;
  onActiveIdChange: (id: string | null) => void;
  /** Moves the player to a note's moment, in ms. */
  onSeek: (ms: number) => void;
  disabled?: boolean;
  rubric?: Rubric;
}

/** Time-stamped grading notes under a take player, shared by audio and whiteboard. */
export const TimedNotesList: React.FC<TimedNotesListProps> = ({
  annotations,
  onChange,
  activeId,
  onActiveIdChange,
  onSeek,
  disabled = false,
  rubric,
}) => {
  const { t } = useTranslation();
  const bankApi = useCommentBankContext();
  const patch = (id: string, change: Partial<WrittenAnswerAnnotation>) =>
    onChange(annotations.map((x) => (x.id === id ? { ...x, ...change } : x)));
  const sorted = useMemo(
    () => [...annotations].sort((a, b) => a.from - b.from),
    [annotations]
  );
  return (
    <ul className="mt-3 flex flex-col gap-1.5">
      {sorted.length === 0 && (
        <li className="text-xs italic leading-relaxed text-slate-500">
          {t('quizMediaResponse.grading.player.noComments')}
        </li>
      )}
      {sorted.map((a, index) => (
        <li
          key={a.id}
          className={`rounded-lg border p-2 transition-colors ${
            a.id === activeId
              ? 'border-brand-blue-primary bg-brand-blue-lighter'
              : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex items-center gap-2">
            <Button
              type="button"
              onClick={() => {
                onActiveIdChange(a.id);
                onSeek(a.from);
              }}
              {...tourFieldAttr(
                'quiz-grading.audio-note-seek',
                'quiz',
                String(index)
              )}
              variant="secondary"
              textCase="sentence"
              size="xs"
              className="tabular-nums"
              aria-label={t('quizMediaResponse.grading.player.seekTo', {
                time: formatTimecode(a.from),
              })}
            >
              {formatTimecode(a.from)}
            </Button>
            <IconButton
              icon={<Trash2 aria-hidden className="h-3.5 w-3.5" />}
              label={t('quizMediaResponse.grading.player.removeComment', {
                time: formatTimecode(a.from),
              })}
              variant="danger-hover"
              size="xs"
              shape="tight"
              className="ml-auto"
              disabled={disabled}
              onClick={() => {
                onChange(annotations.filter((x) => x.id !== a.id));
                if (activeId === a.id) onActiveIdChange(null);
              }}
              {...tourFieldAttr(
                'quiz-grading.audio-note-remove',
                'quiz',
                String(index)
              )}
            />
          </div>
          {rubric && (
            <div className="mt-1.5">
              <RubricStrandChips
                rubric={rubric}
                value={a.rubricCriteria}
                disabled={disabled}
                onToggle={(criterionId) =>
                  onChange(
                    annotations.map((x) =>
                      x.id === a.id
                        ? {
                            ...x,
                            rubricCriteria: toggleStrandTag(
                              x.rubricCriteria,
                              criterionId,
                              rubric
                            ),
                          }
                        : x
                    )
                  )
                }
              />
            </div>
          )}
          {bankApi && (
            <div className="mt-1.5">
              <CommentBankPicker
                value={a.bankComments}
                disabled={disabled}
                onToggle={(item) =>
                  patch(a.id, bankTogglePatch(a, item, bankApi.bank))
                }
              />
            </div>
          )}
          <label className="mt-1.5 block">
            <span className="sr-only">
              {t('quizMediaResponse.grading.player.commentLabel', {
                time: formatTimecode(a.from),
              })}
            </span>
            <TextAreaField
              value={a.comment ?? ''}
              disabled={disabled}
              rows={2}
              placeholder={t(
                'quizMediaResponse.grading.player.commentPlaceholder'
              )}
              onFocus={() => onActiveIdChange(a.id)}
              anchor={tourFieldAttr(
                'quiz-grading.audio-note-comment',
                'quiz',
                String(index)
              )}
              onChange={(v) =>
                onChange(
                  annotations.map((x) =>
                    x.id === a.id ? { ...x, comment: v } : x
                  )
                )
              }
              size="sm"
              resize="none"
            />
          </label>
          {bankApi && !disabled && (
            <div className="mt-1.5">
              <SaveToBankButton
                text={a.comment ?? ''}
                onSaved={(item) =>
                  patch(a.id, {
                    bankComments: toggleBankTag(
                      a.bankComments,
                      item,
                      bankApi.bank
                    ),
                  })
                }
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
};

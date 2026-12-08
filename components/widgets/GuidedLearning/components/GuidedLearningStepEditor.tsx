import React, { useRef, useState } from 'react';
import { AddLink } from '@/components/common/AddLink';
import { Loader2, Trash2, Upload } from 'lucide-react';
import {
  GuidedLearningStep,
  GuidedLearningInteractionType,
  GuidedLearningQuestionType,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useStorage } from '@/hooks/useStorage';
import { GL_MAX_VIDEO_BYTES } from '@/utils/guidedLearningMedia';
import { INTERACTION_TYPES } from './editorShared/setOptions';
import { TargetsField } from '@/components/quiz/targets/TargetsField';
import { tourAttr } from '@/config/tourAnchors';
import { Checkbox } from '@/components/common/Checkbox';

import { TextLinkButton } from '@/components/common/TextLinkButton';
import { SectionLabel } from '@/components/common/SectionLabel';
interface Props {
  step: GuidedLearningStep;
  /** 1-indexed position of this step among all steps. Shown in the header. */
  stepNumber: number;
  imageCount: number;
  onChange: (updated: GuidedLearningStep) => void;
  onDelete: () => void;
}

const QUESTION_TYPES: { value: GuidedLearningQuestionType; label: string }[] = [
  { value: 'multiple-choice', label: 'Multiple Choice' },
  { value: 'matching', label: 'Matching' },
  { value: 'sorting', label: 'Sorting' },
];

const TOOLTIP_POSITIONS: NonNullable<GuidedLearningStep['tooltipPosition']>[] =
  ['auto', 'above', 'below', 'left', 'right'];

const BANNER_TONES: NonNullable<GuidedLearningStep['bannerTone']>[] = [
  'blue',
  'red',
  'neutral',
];

const labelClass =
  'block text-slate-600 font-bold uppercase tracking-wider mb-1 text-xs';
const inputClass =
  'w-full bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 focus:border-brand-blue-primary px-3 py-2 text-sm';
const selectClass = `${inputClass} appearance-none`;

export const GuidedLearningStepEditor: React.FC<Props> = ({
  step,
  stepNumber,
  imageCount,
  onChange,
  onDelete,
}) => {
  const update = (patch: Partial<GuidedLearningStep>) =>
    onChange({ ...step, ...patch });

  const interactionLabel =
    INTERACTION_TYPES.find((t) => t.value === step.interactionType)?.label ??
    step.interactionType;

  const trimmedLabel = step.label?.trim() ?? '';
  const headerLabel =
    trimmedLabel.length > 0 ? trimmedLabel : `Hotspot ${stepNumber}`;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-white sticky top-0">
        <div className="min-w-0">
          <SectionLabel as="div" size="xs" tracking="wider" space="none">
            Step {stepNumber}
            <span className="mx-1.5">·</span>
            {interactionLabel}
            <span className="mx-1.5">·</span>
            <span className="font-mono normal-case tracking-normal">
              {step.xPct.toFixed(0)}%, {step.yPct.toFixed(0)}%
            </span>
          </SectionLabel>
          <h4 className="text-base font-bold text-slate-900 truncate mt-0.5">
            {headerLabel}
          </h4>
        </div>
        <button
          onClick={onDelete}
          className="flex items-center gap-1.5 text-red-600 hover:bg-red-50 hover:text-red-700 transition-colors px-3 py-1.5 rounded-lg text-xs font-bold"
          {...tourAttr('gl-editor.step-delete')}
          aria-label="Delete step"
        >
          <Trash2 className="w-4 h-4" />
          Delete
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
        {/* Label */}
        <div>
          <SectionLabel size="xs" tracking="wider" tone="secondary" space="xs">
            Label (optional)
          </SectionLabel>
          <input
            type="text"
            value={step.label ?? ''}
            onChange={(e) => update({ label: e.target.value })}
            {...tourAttr('gl-editor.step-label')}
            placeholder="Step title or caption"
            className={inputClass}
          />
        </div>

        {/* Interaction type */}
        <div>
          <SectionLabel size="xs" tracking="wider" tone="secondary" space="xs">
            Interaction Type
          </SectionLabel>
          <select
            {...tourAttr('gl-editor.step-interaction')}
            value={step.interactionType}
            onChange={(e) =>
              update({
                interactionType: e.target
                  .value as GuidedLearningInteractionType,
              })
            }
            className={selectClass}
          >
            {INTERACTION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {imageCount >= 2 && (
          <div>
            <SectionLabel
              size="xs"
              tracking="wider"
              tone="secondary"
              space="xs"
            >
              Slide
            </SectionLabel>
            <select
              {...tourAttr('gl-editor.step-slide')}
              value={step.imageIndex}
              onChange={(e) =>
                update({ imageIndex: parseInt(e.target.value, 10) || 0 })
              }
              className={selectClass}
            >
              {Array.from({ length: imageCount }, (_, i) => (
                <option key={i} value={i}>
                  Slide {i + 1}
                </option>
              ))}
            </select>
          </div>
        )}

        <label className="flex items-start gap-2 text-sm text-slate-700">
          <Checkbox
            anchor={tourAttr('gl-editor.step-hide-marker')}
            checked={Boolean(step.hotspotAlwaysHidden ?? step.hideStepNumber)}
            onChange={(checked) => update({ hotspotAlwaysHidden: checked })}
            className="mt-0.5"
          />
          <span>Always hide hotspot marker</span>
        </label>

        {/* Text content */}
        {(step.interactionType === 'text-popover' ||
          step.interactionType === 'tooltip') && (
          <div>
            <SectionLabel
              size="xs"
              tracking="wider"
              tone="secondary"
              space="xs"
            >
              Text Content
            </SectionLabel>
            <textarea
              value={step.text ?? ''}
              onChange={(e) => update({ text: e.target.value })}
              rows={4}
              {...tourAttr('gl-editor.step-text')}
              placeholder="Enter the text to display…"
              className={`${inputClass} resize-none`}
            />
          </div>
        )}

        {step.interactionType === 'tooltip' && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                tone="secondary"
                space="xs"
              >
                Tooltip Position
              </SectionLabel>
              <select
                {...tourAttr('gl-editor.step-tooltip-position')}
                value={step.tooltipPosition ?? 'auto'}
                onChange={(e) =>
                  update({
                    tooltipPosition: e.target
                      .value as GuidedLearningStep['tooltipPosition'],
                  })
                }
                className={selectClass}
              >
                {TOOLTIP_POSITIONS.map((position) => (
                  <option key={position} value={position}>
                    {position[0].toUpperCase() + position.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                tone="secondary"
                space="xs"
              >
                Tooltip Offset ({step.tooltipOffset ?? 12}px)
              </SectionLabel>
              <input
                type="range"
                min={0}
                max={48}
                step={2}
                {...tourAttr('gl-editor.step-tooltip-offset')}
                value={step.tooltipOffset ?? 12}
                onChange={(e) =>
                  update({ tooltipOffset: parseInt(e.target.value, 10) })
                }
                className="w-full accent-brand-blue-primary"
              />
            </div>
          </div>
        )}

        {/* Audio: upload or external URL */}
        {step.interactionType === 'audio' && (
          <div>
            <SectionLabel
              size="xs"
              tracking="wider"
              tone="secondary"
              space="xs"
            >
              Audio
            </SectionLabel>
            <input
              type="url"
              value={step.audioUrl ?? ''}
              onChange={(e) =>
                update({
                  audioUrl: e.target.value,
                  audioStoragePath: undefined,
                })
              }
              {...tourAttr('gl-editor.step-audio-url')}
              placeholder="Paste an audio URL (.mp3, .wav, .ogg)…"
              className={inputClass}
            />
            <StepMediaUpload
              accept="audio/*"
              buttonLabel="…or upload an audio file"
              onUploaded={(url, storagePath) =>
                update({ audioUrl: url, audioStoragePath: storagePath })
              }
            />
          </div>
        )}

        {/* Video: upload or YouTube/external URL */}
        {step.interactionType === 'video' && (
          <div>
            <SectionLabel
              size="xs"
              tracking="wider"
              tone="secondary"
              space="xs"
            >
              Video
            </SectionLabel>
            <input
              type="url"
              value={step.videoUrl ?? ''}
              onChange={(e) =>
                update({
                  videoUrl: e.target.value,
                  videoStoragePath: undefined,
                })
              }
              {...tourAttr('gl-editor.step-video-url')}
              placeholder="Paste a YouTube or direct video URL…"
              className={inputClass}
            />
            <StepMediaUpload
              accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              buttonLabel="…or upload an MP4/WebM file"
              onUploaded={(url, storagePath) =>
                update({ videoUrl: url, videoStoragePath: storagePath })
              }
            />
          </div>
        )}

        {/* Pan-zoom scale */}
        {(step.interactionType === 'pan-zoom' ||
          step.interactionType === 'pan-zoom-spotlight') && (
          <div>
            <SectionLabel
              size="xs"
              tracking="wider"
              tone="secondary"
              space="xs"
            >
              Zoom Level: {step.panZoomScale ?? 2.5}×
            </SectionLabel>
            <input
              type="range"
              min={1.5}
              max={6}
              step={0.5}
              {...tourAttr('gl-editor.step-zoom')}
              value={step.panZoomScale ?? 2.5}
              onChange={(e) =>
                update({ panZoomScale: parseFloat(e.target.value) })
              }
              className="w-full accent-brand-blue-primary"
            />
          </div>
        )}

        {/* Spotlight radius */}
        {(step.interactionType === 'spotlight' ||
          step.interactionType === 'pan-zoom-spotlight') && (
          <div>
            <SectionLabel
              size="xs"
              tracking="wider"
              tone="secondary"
              space="xs"
            >
              Spotlight Radius: {step.spotlightRadius ?? 25}%
            </SectionLabel>
            <input
              type="range"
              min={5}
              max={50}
              step={1}
              {...tourAttr('gl-editor.step-spotlight')}
              value={step.spotlightRadius ?? 25}
              onChange={(e) =>
                update({ spotlightRadius: parseInt(e.target.value) })
              }
              className="w-full accent-brand-blue-primary"
            />
          </div>
        )}

        {(step.interactionType === 'pan-zoom' ||
          step.interactionType === 'spotlight' ||
          step.interactionType === 'pan-zoom-spotlight') && (
          <>
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                tone="secondary"
                space="xs"
              >
                Overlay Style
              </SectionLabel>
              <select
                {...tourAttr('gl-editor.step-overlay')}
                value={step.showOverlay ?? 'none'}
                onChange={(e) =>
                  update({
                    showOverlay: e.target
                      .value as GuidedLearningStep['showOverlay'],
                  })
                }
                className={selectClass}
              >
                <option value="none">None</option>
                <option value="popover">Popover</option>
                <option value="tooltip">Tooltip</option>
                <option value="banner">Banner</option>
              </select>
            </div>

            {(step.showOverlay ?? 'none') !== 'none' && (
              <div>
                <SectionLabel
                  size="xs"
                  tracking="wider"
                  tone="secondary"
                  space="xs"
                >
                  Text Content
                </SectionLabel>
                <textarea
                  value={step.text ?? ''}
                  onChange={(e) => update({ text: e.target.value })}
                  rows={4}
                  {...tourAttr('gl-editor.step-overlay-text')}
                  placeholder="Enter overlay text…"
                  className={`${inputClass} resize-none`}
                />
              </div>
            )}

            {step.showOverlay === 'tooltip' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <SectionLabel
                    size="xs"
                    tracking="wider"
                    tone="secondary"
                    space="xs"
                  >
                    Tooltip Position
                  </SectionLabel>
                  <select
                    {...tourAttr('gl-editor.step-tooltip-position')}
                    value={step.tooltipPosition ?? 'auto'}
                    onChange={(e) =>
                      update({
                        tooltipPosition: e.target
                          .value as GuidedLearningStep['tooltipPosition'],
                      })
                    }
                    className={selectClass}
                  >
                    {TOOLTIP_POSITIONS.map((position) => (
                      <option key={position} value={position}>
                        {position[0].toUpperCase() + position.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <SectionLabel
                    size="xs"
                    tracking="wider"
                    tone="secondary"
                    space="xs"
                  >
                    Tooltip Offset ({step.tooltipOffset ?? 12}px)
                  </SectionLabel>
                  <input
                    type="range"
                    min={0}
                    max={48}
                    step={2}
                    {...tourAttr('gl-editor.step-tooltip-offset')}
                    value={step.tooltipOffset ?? 12}
                    onChange={(e) =>
                      update({
                        tooltipOffset: parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full accent-brand-blue-primary"
                  />
                </div>
              </div>
            )}

            {step.showOverlay === 'banner' && (
              <div>
                <SectionLabel
                  size="xs"
                  tracking="wider"
                  tone="secondary"
                  space="xs"
                >
                  Banner Tone
                </SectionLabel>
                <select
                  {...tourAttr('gl-editor.step-banner-tone')}
                  value={step.bannerTone ?? 'blue'}
                  onChange={(e) =>
                    update({
                      bannerTone: e.target
                        .value as GuidedLearningStep['bannerTone'],
                    })
                  }
                  className={selectClass}
                >
                  {BANNER_TONES.map((tone) => (
                    <option key={tone} value={tone}>
                      {tone[0].toUpperCase() + tone.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}

        {/* Question */}
        {step.interactionType === 'question' && (
          <QuestionEditor step={step} onChange={onChange} />
        )}

        {/* Auto-advance duration (for guided mode) */}
        <div>
          <SectionLabel size="xs" tracking="wider" tone="secondary" space="xs">
            Auto-advance (seconds, 0 = off)
          </SectionLabel>
          <input
            type="number"
            min={0}
            max={120}
            {...tourAttr('gl-editor.step-auto-advance')}
            value={step.autoAdvanceDuration ?? 0}
            onChange={(e) =>
              update({ autoAdvanceDuration: parseInt(e.target.value) || 0 })
            }
            className={`${inputClass} w-24`}
          />
        </div>
      </div>
    </div>
  );
};

/**
 * Inline file-upload row for a step's audio/video media. Uploads to the
 * user's media path in Firebase Storage (Drive image links can't stream
 * AV files) and hands back the download URL + storage path.
 */
const StepMediaUpload: React.FC<{
  accept: string;
  buttonLabel: string;
  onUploaded: (url: string, storagePath: string) => void;
}> = ({ accept, buttonLabel, onUploaded }) => {
  const { user } = useAuth();
  const { uploadGuidedLearningMedia } = useStorage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const handleFile = async (file: File) => {
    if (!user) return;
    // Guard against oversized AV uploads (e.g. a raw screen recording dropped
    // in as step media) before kicking off the upload — otherwise the user
    // sees a long stall or a generic Storage error. validateSlideFile isn't
    // used here because it rejects audio outright (audio isn't a slide kind),
    // so we apply the video byte cap, which is the relevant limit for both
    // the audio and video step-media inputs.
    if (file.size > GL_MAX_VIDEO_BYTES) {
      setError(
        `"${file.name}" is too large (max ${Math.round(
          GL_MAX_VIDEO_BYTES / 1024 / 1024
        )}MB).`
      );
      return;
    }
    setError('');
    setProgress(0);
    try {
      const { url, storagePath } = await uploadGuidedLearningMedia(
        user.uid,
        file,
        file.name.replace(/[^\w.-]+/g, '_'),
        setProgress
      );
      onUploaded(url, storagePath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="mt-1.5">
      {/* no-tour-anchor: hidden file input opened by its visible upload button */}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = '';
        }}
      />
      <TextLinkButton
        onClick={() => inputRef.current?.click()}
        disabled={progress !== null}
        anchor={tourAttr('gl-editor.step-upload')}
        tone="brand"
        block
      >
        {progress !== null ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Uploading… {progress}%
          </>
        ) : (
          <>
            <Upload className="w-3.5 h-3.5" />
            {buttonLabel}
          </>
        )}
      </TextLinkButton>
      {error && (
        <p className="text-red-600 text-xs font-medium mt-1">{error}</p>
      )}
    </div>
  );
};

interface QuestionEditorProps {
  step: GuidedLearningStep;
  onChange: (updated: GuidedLearningStep) => void;
}

const QuestionEditor: React.FC<QuestionEditorProps> = ({ step, onChange }) => {
  const { canAccessFeature } = useAuth();
  const q = step.question ?? {
    type: 'multiple-choice' as GuidedLearningQuestionType,
    text: '',
    choices: ['', '', '', ''],
    correctAnswer: '',
  };

  const updateQ = (patch: Partial<typeof q>) => {
    onChange({ ...step, question: { ...q, ...patch } });
  };

  return (
    <div className="space-y-3 border border-slate-200 bg-slate-50 rounded-lg p-3">
      <div>
        <SectionLabel size="xs" tracking="wider" tone="secondary" space="xs">
          Question Type
        </SectionLabel>
        <select
          {...tourAttr('gl-editor.question-type')}
          value={q.type}
          onChange={(e) =>
            updateQ({ type: e.target.value as GuidedLearningQuestionType })
          }
          className={selectClass}
        >
          {QUESTION_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <SectionLabel size="xs" tracking="wider" tone="secondary" space="xs">
          Question Text
        </SectionLabel>
        <textarea
          value={q.text}
          onChange={(e) => updateQ({ text: e.target.value })}
          rows={2}
          {...tourAttr('gl-editor.question-text')}
          placeholder="Enter your question…"
          className={`${inputClass} resize-none`}
        />
      </div>

      {q.type === 'multiple-choice' && (
        <MCEditor q={q} updateQ={updateQ} stepId={step.id} />
      )}
      {q.type === 'matching' && <MatchingEditor q={q} updateQ={updateQ} />}
      {q.type === 'sorting' && <SortingEditor q={q} updateQ={updateQ} />}
      {canAccessFeature('gradebook') && (
        <TargetsField
          targets={step.targets}
          labelClassName={labelClass}
          onChange={(targets) => onChange({ ...step, targets })}
        />
      )}
    </div>
  );
};

const MCEditor: React.FC<{
  q: NonNullable<GuidedLearningStep['question']>;
  updateQ: (p: Partial<NonNullable<GuidedLearningStep['question']>>) => void;
  stepId: string;
}> = ({ q, updateQ, stepId }) => {
  const choices = q.choices ?? ['', '', '', ''];

  const setChoice = (idx: number, val: string) => {
    const updated = [...choices];
    updated[idx] = val;
    updateQ({ choices: updated });
  };

  const addChoice = () => updateQ({ choices: [...choices, ''] });
  const removeChoice = (idx: number) => {
    const updated = choices.filter((_, i) => i !== idx);
    updateQ({ choices: updated });
  };

  return (
    <div className="space-y-2">
      <SectionLabel size="xs" tracking="wider" tone="secondary" space="xs">
        Answer Choices (mark correct)
      </SectionLabel>
      {choices.map((choice, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <input
            type="radio"
            name={`correct-${stepId}`}
            checked={q.correctAnswer === choice && choice !== ''}
            onChange={() => updateQ({ correctAnswer: choice })}
            className="accent-emerald-600 shrink-0 w-4 h-4"
            {...tourAttr('gl-editor.question-correct')}
            aria-label={`Mark choice ${idx + 1} as correct`}
          />
          <input
            type="text"
            value={choice}
            onChange={(e) => {
              const newVal = e.target.value;
              const wasCorrect = q.correctAnswer === choice;
              setChoice(idx, newVal);
              if (wasCorrect)
                updateQ({
                  correctAnswer: newVal,
                  choices: choices.map((c, i) => (i === idx ? newVal : c)),
                });
            }}
            {...tourAttr('gl-editor.question-choice')}
            placeholder={`Choice ${idx + 1}`}
            className="flex-1 bg-white border border-slate-300 rounded-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 px-2 py-1.5 text-sm"
          />
          {choices.length > 2 && (
            <button
              onClick={() => removeChoice(idx)}
              className="text-red-500 hover:text-red-700 transition-colors"
              {...tourAttr('gl-editor.question-choice-remove')}
              aria-label="Remove choice"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      ))}
      {choices.length < 6 && (
        <AddLink
          anchor={tourAttr('gl-editor.question-choice-add')}
          onClick={addChoice}
        >
          Add choice
        </AddLink>
      )}
      {!q.correctAnswer && (
        <p className="text-amber-600 font-bold text-xs">
          Mark the correct answer.
        </p>
      )}
    </div>
  );
};

const MatchingEditor: React.FC<{
  q: NonNullable<GuidedLearningStep['question']>;
  updateQ: (p: Partial<NonNullable<GuidedLearningStep['question']>>) => void;
}> = ({ q, updateQ }) => {
  const pairs = q.matchingPairs ?? [{ left: '', right: '' }];

  const setPair = (idx: number, side: 'left' | 'right', val: string) => {
    const updated = pairs.map((p, i) =>
      i === idx ? { ...p, [side]: val } : p
    );
    updateQ({ matchingPairs: updated });
  };

  return (
    <div className="space-y-2">
      <SectionLabel size="xs" tracking="wider" tone="secondary" space="xs">
        Matching Pairs
      </SectionLabel>
      {pairs.map((pair, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <input
            type="text"
            value={pair.left}
            onChange={(e) => setPair(idx, 'left', e.target.value)}
            {...tourAttr('gl-editor.question-match-left')}
            placeholder="Term"
            className="flex-1 bg-white border border-slate-300 rounded-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 px-2 py-1.5 text-sm"
          />
          <span className="text-slate-400 font-bold">→</span>
          <input
            type="text"
            value={pair.right}
            onChange={(e) => setPair(idx, 'right', e.target.value)}
            {...tourAttr('gl-editor.question-match-right')}
            placeholder="Definition"
            className="flex-1 bg-white border border-slate-300 rounded-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 px-2 py-1.5 text-sm"
          />
          {pairs.length > 2 && (
            <button
              onClick={() =>
                updateQ({ matchingPairs: pairs.filter((_, i) => i !== idx) })
              }
              className="text-red-500 hover:text-red-700 transition-colors"
              {...tourAttr('gl-editor.question-match-remove')}
              aria-label="Remove pair"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      ))}
      {pairs.length < 8 && (
        <AddLink
          anchor={tourAttr('gl-editor.question-match-add')}
          onClick={() =>
            updateQ({ matchingPairs: [...pairs, { left: '', right: '' }] })
          }
        >
          Add pair
        </AddLink>
      )}
    </div>
  );
};

const SortingEditor: React.FC<{
  q: NonNullable<GuidedLearningStep['question']>;
  updateQ: (p: Partial<NonNullable<GuidedLearningStep['question']>>) => void;
}> = ({ q, updateQ }) => {
  const items = q.sortingItems ?? [''];

  return (
    <div className="space-y-2">
      <SectionLabel size="xs" tracking="wider" tone="secondary" space="xs">
        Items in correct order
      </SectionLabel>
      {items.map((item, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <span className="text-slate-400 font-mono font-bold text-center w-5 text-xs">
            {idx + 1}.
          </span>
          <input
            type="text"
            value={item}
            onChange={(e) => {
              const updated = [...items];
              updated[idx] = e.target.value;
              updateQ({ sortingItems: updated });
            }}
            {...tourAttr('gl-editor.question-sort-item')}
            placeholder={`Item ${idx + 1}`}
            className="flex-1 bg-white border border-slate-300 rounded-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 px-2 py-1.5 text-sm"
          />
          {items.length > 2 && (
            <button
              onClick={() =>
                updateQ({ sortingItems: items.filter((_, i) => i !== idx) })
              }
              className="text-red-500 hover:text-red-700 transition-colors"
              {...tourAttr('gl-editor.question-sort-remove')}
              aria-label="Remove item"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      ))}
      {items.length < 10 && (
        <AddLink
          anchor={tourAttr('gl-editor.question-sort-add')}
          onClick={() => updateQ({ sortingItems: [...items, ''] })}
        >
          Add item
        </AddLink>
      )}
    </div>
  );
};

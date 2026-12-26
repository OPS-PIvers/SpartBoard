import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Save,
  Trash2,
  PlusCircle,
  Sparkles,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import {
  InstructionalRoutine,
  RoutineStructure,
  RoutineAudience,
} from '@/config/instructionalRoutines';
import { IconPicker } from './IconPicker';
import { ROUTINE_COLORS, ROUTINE_STEP_COLORS } from '@/config/colors';
import { ALL_GRADE_LEVELS } from '@/config/widgetGradeLevels';
import { formatGradeLevelsLabel } from './constants';
import { TOOLS } from '@/config/tools';
import { WidgetType } from '@/types';
import { httpsCallable } from 'firebase/functions';
import { reportAiModelConfigFallback } from '@/utils/aiModelConfigFallback';
import { functions } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { Button } from '@/components/common/Button';
import { AiActionButton } from '@/components/common/AiActionButton';
import { useStorage } from '@/hooks/useStorage';
import { removeBackground, trimImageWhitespace } from '@/utils/imageProcessing';
import { useDialog } from '@/context/useDialog';
import { useDashboard } from '@/context/useDashboard';
import { Card } from '@/components/common/Card';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

const PROCESSING_TOAST = 'ir-library-processing';

const WIDGET_TYPES: WidgetType[] = TOOLS.filter(
  (tool) =>
    !tool.type.startsWith('catalyst') &&
    tool.type !== 'instructionalRoutines' &&
    tool.type !== 'record' &&
    tool.type !== 'magic'
).map((tool) => tool.type as WidgetType);

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

type StepImageType = 'sticker' | 'display';

type RoutineStep = InstructionalRoutine['steps'][number];

const stepKeys = new WeakMap<RoutineStep, string>();

const stepKey = (step: RoutineStep): string => {
  const known = stepKeys.get(step);
  if (known) return known;
  const key = crypto.randomUUID();
  stepKeys.set(step, key);
  return key;
};

const editStep = (
  step: RoutineStep,
  changes: Partial<RoutineStep>
): RoutineStep => {
  const next = { ...step, ...changes };
  stepKeys.set(next, stepKey(step));
  return next;
};

interface LibraryManagerProps {
  routine: InstructionalRoutine;
  onChange: (routine: InstructionalRoutine) => void;
  onSave: () => void;
  onCancel: () => void;
}

export const LibraryManager: React.FC<LibraryManagerProps> = ({
  routine,
  onChange,
  onSave,
  onCancel,
}) => {
  const fieldId = useId();
  const [isGenerating, setIsGenerating] = useState(false);
  const { user } = useAuth();
  const { uploadSticker, uploadDisplayImage } = useStorage();
  const routineRef = useRef(routine);
  useLayoutEffect(() => {
    routineRef.current = routine;
  });
  const openRef = useRef(true);
  useLayoutEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
    };
  }, []);
  const [uploadingStickerKey, setUploadingStickerKey] = useState<string | null>(
    null
  );
  const [uploadingImageKey, setUploadingImageKey] = useState<string | null>(
    null
  );
  const { showPrompt } = useDialog();
  const { addToast, removeToast } = useDashboard();
  const showProcessing = (message: string) =>
    addToast(message, 'loading', undefined, {
      replaceKey: PROCESSING_TOAST,
      persist: true,
    });
  const showError = (message: string) => {
    removeToast(PROCESSING_TOAST);
    addToast(message, 'error');
  };

  const handleMagicDesign = async (prompt: string) => {
    setIsGenerating(true);
    const asked = routineRef.current;
    try {
      const generate = httpsCallable(functions, 'generateWithAI', {
        timeout: 310_000,
      });
      const result = await generate({
        type: 'instructional-routine',
        prompt,
      });

      const data = result.data as Partial<InstructionalRoutine> & {
        _modelConfigUsedFallback?: boolean;
      };
      reportAiModelConfigFallback(data._modelConfigUsedFallback);

      if (!openRef.current) return;
      const current = routineRef.current;
      const drafted: Partial<InstructionalRoutine> = {
        name: data.name,
        grades: data.grades,
        icon: data.icon,
        color: data.color,
        steps: data.steps?.map((s) => ({ ...s, stickerUrl: undefined })),
      };
      const untouched = Object.fromEntries(
        Object.entries(drafted).filter(
          ([field, value]) =>
            value !== undefined &&
            value !== null &&
            current[field as keyof InstructionalRoutine] ===
              asked[field as keyof InstructionalRoutine]
        )
      );
      onChange({ ...current, ...untouched });
      if (drafted.steps && current.steps !== asked.steps) {
        addToast(
          'Your step edits were kept. Run Draft with AI again to replace the steps.',
          'info'
        );
      }
    } catch (error) {
      console.error('Magic Design failed:', error);
      showError('Failed to generate routine. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  const uploadStepFile = async (
    file: File,
    type: StepImageType
  ): Promise<string> => {
    if (!user) throw new Error('Not signed in');
    showProcessing(
      type === 'sticker'
        ? 'Processing sticker... This may take a few seconds for large images.'
        : 'Uploading display image...'
    );
    let finalFile = file;

    if (type === 'sticker') {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error ?? new Error('Read failed'));
        reader.readAsDataURL(file);
      });

      const noBg = await removeBackground(dataUrl);
      const trimmed = await trimImageWhitespace(noBg);

      showProcessing('Uploading sticker...');
      const response = await fetch(trimmed);
      const blob = await response.blob();
      finalFile = new File(
        [blob],
        file.name.replace(/\.[^/.]+$/, '') + '.png',
        {
          type: 'image/png',
        }
      );
    }

    const url =
      type === 'sticker'
        ? await uploadSticker(user.uid, finalFile, { districtAsset: true })
        : await uploadDisplayImage(user.uid, finalFile, {
            districtAsset: true,
          });
    removeToast(PROCESSING_TOAST);
    return url;
  };

  const setStepImage = (
    key: string,
    type: StepImageType,
    url: string | undefined
  ) => {
    const current = routineRef.current;
    if (!openRef.current) return;
    if (!current.steps.some((s) => stepKey(s) === key)) return;
    const field = type === 'sticker' ? 'stickerUrl' : 'imageUrl';
    const nextSteps = current.steps.map((s) =>
      stepKey(s) === key ? editStep(s, { [field]: url }) : s
    );
    onChange({ ...current, steps: nextSteps });
  };

  const pickerUpload = async (
    file: File,
    key: string,
    type: StepImageType
  ): Promise<string> => {
    const setUploading =
      type === 'sticker' ? setUploadingStickerKey : setUploadingImageKey;
    setUploading(key);
    try {
      return await uploadStepFile(file, type);
    } catch (e) {
      console.error(`${type} upload failed:`, e);
      removeToast(PROCESSING_TOAST);
      throw e;
    } finally {
      setUploading(null);
    }
  };

  const anyUploading =
    uploadingStickerKey !== null || uploadingImageKey !== null;

  const updateStep = (
    index: number,
    changes: Partial<InstructionalRoutine['steps'][number]>
  ) => {
    const steps = [...routine.steps];
    steps[index] = editStep(steps[index], changes);
    onChange({ ...routine, steps });
  };

  const stepImagePicker = (index: number, type: StepImageType) => {
    const step = routine.steps[index];
    const url = type === 'sticker' ? step.stickerUrl : step.imageUrl;
    const field = `step-${index + 1}`;
    return (
      <div className="relative group/upload">
        <ImagePicker
          layout="button"
          label={
            type === 'sticker'
              ? 'Upload custom sticker (transparent background)'
              : 'Upload display image'
          }
          maxBytes={MAX_IMAGE_SIZE_BYTES}
          disabled={anyUploading}
          tourScope={{ type: 'admin', field: `${field}-${type}` }}
          tourOverrides={{
            open:
              type === 'sticker'
                ? tourFieldAttr(
                    'admin.routines.editor-step-sticker',
                    'admin',
                    field
                  )
                : tourFieldAttr(
                    'admin.routines.editor-step-image',
                    'admin',
                    field
                  ),
          }}
          buttonClassName="p-1.5 hover:bg-slate-100 rounded-lg border border-transparent hover:border-slate-200 transition-colors disabled:opacity-40"
          upload={(file) => pickerUpload(file, stepKey(step), type)}
          onChange={(next) => setStepImage(stepKey(step), type, next)}
          buttonContent={(busy) =>
            busy ? (
              <Spinner size="sm" className="text-blue-500" />
            ) : url ? (
              <img
                src={url}
                alt={type === 'sticker' ? 'Sticker' : 'Display'}
                className={
                  type === 'sticker'
                    ? 'w-6 h-6 object-contain'
                    : 'w-6 h-6 object-cover rounded-sm'
                }
              />
            ) : type === 'sticker' ? (
              <Sparkles
                size={16}
                className="text-slate-400 group-hover/upload:text-blue-500"
              />
            ) : (
              <ImageIcon
                size={16}
                className="text-slate-400 group-hover/upload:text-blue-500"
              />
            )
          }
        />
        {url && !anyUploading && (
          <button
            type="button"
            onClick={() => setStepImage(stepKey(step), type, undefined)}
            aria-label="Remove image"
            className="absolute -top-1 -right-1 bg-red-500 text-white rounded-full p-0.5 opacity-0 group-hover/upload:opacity-100 focus-visible:opacity-100 touch:opacity-100 transition-opacity"
            {...(type === 'sticker'
              ? tourFieldAttr(
                  'admin.routines.editor-step-sticker-remove',
                  'admin',
                  field
                )
              : tourFieldAttr(
                  'admin.routines.editor-step-image-remove',
                  'admin',
                  field
                ))}
          >
            <X size={10} />
          </button>
        )}
      </div>
    );
  };

  const draftWithAi = async () => {
    const prompt = (
      await showPrompt(
        'Describe the instructional routine you want to create',
        {
          title: 'Draft with AI',
          placeholder:
            'e.g., "A 3-step routine for peer review where students swap papers twice"',
          multiline: true,
          confirmLabel: 'Generate',
        }
      )
    )?.trim();
    if (prompt) await handleMagicDesign(prompt);
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 p-4 overflow-y-auto custom-scrollbar">
      <div className="flex items-center gap-2 mb-4">
        <button
          aria-label="Back"
          onClick={onCancel}
          {...tourAttr('admin.routines.editor-back')}
          className="p-1 hover:bg-slate-200 rounded-full"
        >
          <ArrowLeft size={18} />
        </button>
        <SectionLabel
          as="h3"
          size="xs"
          weight="black"
          space="none"
          className="flex-1"
        >
          {routine.id ? 'Edit Routine Template' : 'Add New Routine'}
        </SectionLabel>
        <AiActionButton
          size="sm"
          busy={isGenerating}
          anchor={tourAttr('admin.routines.editor-ai')}
          onClick={() => void draftWithAi()}
        />
        <Button
          type="button"
          size="sm"
          textCase="sentence"
          onClick={onSave}
          {...tourAttr('admin.routines.editor-save')}
          disabled={!routine.name}
          icon={<Save size={14} aria-hidden />}
        >
          Save to Library
        </Button>
      </div>

      <Card padding="md" className="space-y-4 mb-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label
              htmlFor={`${fieldId}-routine-name`}
              className="text-xxxs font-black uppercase text-slate-500 ml-1"
            >
              Routine Name
            </label>
            <input
              id={`${fieldId}-routine-name`}
              type="text"
              value={routine.name}
              onChange={(e) =>
                onChange({
                  ...routine,
                  name: e.target.value,
                })
              }
              placeholder="e.g. Think-Pair-Share"
              {...tourAttr('admin.routines.editor-name')}
              className="w-full bg-slate-50 border-none rounded-xl px-3 py-2 text-xs font-bold text-slate-700 focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="space-y-1 text-left">
            <label className="text-xxxs font-black uppercase text-slate-500 ml-1">
              Main Icon & Color
            </label>
            <div className="flex gap-2">
              <IconPicker
                currentIcon={routine.icon}
                anchor={tourAttr('admin.routines.editor-icon')}
                onSelect={(icon) =>
                  onChange({
                    ...routine,
                    icon,
                  })
                }
              />
              <select
                aria-label="Color"
                value={routine.color ?? 'blue'}
                {...tourAttr('admin.routines.editor-color')}
                onChange={(e) =>
                  onChange({
                    ...routine,
                    color: e.target.value,
                  })
                }
                className="bg-slate-50 border-none rounded-xl px-2 py-2 text-xs font-bold text-slate-700 focus:ring-2 focus:ring-blue-500 flex-1"
              >
                {ROUTINE_COLORS.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xxxs font-black uppercase text-slate-500 ml-1">
              Structure, Audience & Layout
            </label>
            <div className="flex gap-2">
              <select
                aria-label="Structure"
                value={routine.structure ?? 'linear'}
                {...tourAttr('admin.routines.editor-structure')}
                onChange={(e) =>
                  onChange({
                    ...routine,
                    structure: e.target.value as RoutineStructure,
                  })
                }
                className="bg-slate-50 border-none rounded-xl px-2 py-2 text-xs font-bold text-slate-700 focus:ring-2 focus:ring-blue-500 flex-1"
              >
                <option value="linear">Linear Steps</option>
                <option value="cycle">Cycle Process</option>
                <option value="visual-cue">Visual Cues</option>
                <option value="components">Components</option>
              </select>
              <select
                aria-label="Audience"
                value={routine.audience ?? 'student'}
                {...tourAttr('admin.routines.editor-audience')}
                onChange={(e) =>
                  onChange({
                    ...routine,
                    audience: e.target.value as RoutineAudience,
                  })
                }
                className="bg-slate-50 border-none rounded-xl px-2 py-2 text-xs font-bold text-slate-700 focus:ring-2 focus:ring-blue-500 flex-1"
              >
                <option value="student">For Students</option>
                <option value="teacher">For Teachers</option>
              </select>
              <select
                aria-label="Layout"
                value={routine.layout ?? 'list'}
                {...tourAttr('admin.routines.editor-layout')}
                onChange={(e) =>
                  onChange({
                    ...routine,
                    layout: e.target.value as 'list' | 'grid' | 'hero',
                  })
                }
                className="bg-slate-50 border-none rounded-xl px-2 py-2 text-xs font-bold text-slate-700 focus:ring-2 focus:ring-blue-500 flex-1"
              >
                <option value="list">List Layout</option>
                <option value="grid">Grid Layout</option>
                <option value="hero">Hero Layout</option>
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <span
              id={`${fieldId}-grade-levels`}
              className="text-xxxs font-black uppercase text-slate-500 ml-1"
            >
              Grade Levels
            </span>
            <div
              role="group"
              aria-labelledby={`${fieldId}-grade-levels`}
              className="flex flex-wrap gap-1"
            >
              {ALL_GRADE_LEVELS.map((level) => {
                const isSelected = routine.gradeLevels?.includes(level);
                return (
                  <button
                    key={level}
                    {...tourFieldAttr(
                      'admin.routines.editor-grade',
                      'admin',
                      level
                    )}
                    onClick={() => {
                      const current = routine.gradeLevels ?? [];
                      const next = isSelected
                        ? current.filter((l) => l !== level)
                        : [...current, level];

                      const gradesStr = formatGradeLevelsLabel(next);

                      onChange({
                        ...routine,
                        gradeLevels: next,
                        grades: gradesStr,
                      });
                    }}
                    aria-pressed={isSelected}
                    className={`px-2 py-1 rounded-lg text-xxs font-black uppercase transition-all ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {level}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div
          className="space-y-3 pt-4 border-t"
          role="group"
          aria-labelledby="routine-default-steps-label"
        >
          <SettingsLabel as="span" id="routine-default-steps-label">
            Default Steps
          </SettingsLabel>
          {routine.steps.map((step, i) => (
            <div
              key={stepKey(step)}
              className="flex gap-2 items-center bg-slate-50 p-3 rounded-xl border border-slate-100 group"
            >
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <IconPicker
                    currentIcon={step.icon ?? 'Zap'}
                    anchor={tourFieldAttr(
                      'admin.routines.editor-step-icon',
                      'admin',
                      `step-${i + 1}`
                    )}
                    color={step.color}
                    onSelect={(icon) => {
                      updateStep(i, { icon });
                    }}
                  />
                  <div className="flex items-center gap-1">
                    <>
                      {stepImagePicker(i, 'sticker')}
                      {stepImagePicker(i, 'display')}
                    </>
                  </div>
                  <input
                    type="text"
                    value={step.label ?? ''}
                    {...tourFieldAttr(
                      'admin.routines.editor-step-label',
                      'admin',
                      `step-${i + 1}`
                    )}
                    onChange={(e) => {
                      updateStep(i, { label: e.target.value });
                    }}
                    placeholder="Label"
                    className="w-16 bg-white border-none rounded-sm px-2 py-0.5 text-xxs font-bold text-emerald-600"
                  />
                  <select
                    aria-label={`Step ${i + 1} color`}
                    value={step.color ?? 'blue'}
                    {...tourFieldAttr(
                      'admin.routines.editor-step-color',
                      'admin',
                      `step-${i + 1}`
                    )}
                    onChange={(e) => {
                      updateStep(i, { color: e.target.value });
                    }}
                    className="bg-white border-none rounded-sm px-2 py-0.5 text-xxs font-bold text-slate-600"
                  >
                    {ROUTINE_STEP_COLORS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  value={step.text}
                  {...tourFieldAttr(
                    'admin.routines.editor-step-text',
                    'admin',
                    `step-${i + 1}`
                  )}
                  onChange={(e) => {
                    updateStep(i, { text: e.target.value });
                  }}
                  rows={1}
                  placeholder="Instruction text..."
                  className="w-full text-xxs font-bold bg-white border-none rounded-lg px-2 py-1 leading-tight resize-none text-slate-800"
                />
                <div className="flex items-center gap-2 mt-1 bg-white/50 p-1.5 rounded-lg border border-slate-100">
                  <label
                    htmlFor={`${fieldId}-widget-${i}`}
                    className="text-xxxs font-black text-slate-500 uppercase tracking-widest"
                  >
                    Connect Widget:
                  </label>
                  <select
                    id={`${fieldId}-widget-${i}`}
                    value={step.attachedWidget?.type ?? ''}
                    {...tourFieldAttr(
                      'admin.routines.editor-step-widget',
                      'admin',
                      `step-${i + 1}`
                    )}
                    onChange={(e) => {
                      const nextSteps = [...routine.steps];
                      const val = e.target.value;
                      if (!val) {
                        nextSteps[i] = editStep(step, {
                          attachedWidget: undefined,
                        });
                      } else {
                        const tool = TOOLS.find((t) => t.type === val);
                        nextSteps[i] = editStep(step, {
                          attachedWidget: {
                            type: val,
                            label: tool?.label ?? val,
                          },
                        });
                      }
                      onChange({ ...routine, steps: nextSteps });
                    }}
                    className="bg-white border border-slate-200 rounded-sm px-2 py-0.5 text-xxs font-bold text-slate-700 flex-1"
                  >
                    <option value="">None</option>
                    {WIDGET_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {TOOLS.find((tool) => tool.type === t)?.label ?? t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                aria-label={`Remove step ${i + 1}`}
                onClick={() => {
                  const nextSteps = routine.steps.filter((_, idx) => idx !== i);
                  onChange({
                    ...routine,
                    steps: nextSteps,
                  });
                }}
                className="p-2 text-red-400 hover:bg-red-50 rounded-lg"
                {...tourFieldAttr(
                  'admin.routines.editor-step-remove',
                  'admin',
                  `step-${i + 1}`
                )}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button
            onClick={() => {
              const nextSteps = [
                ...routine.steps,
                { text: '', icon: 'Zap', color: 'blue', label: 'Step' },
              ];
              onChange({
                ...routine,
                steps: nextSteps,
              });
            }}
            className="w-full py-2 border-2 border-dashed border-slate-200 rounded-xl text-slate-500 hover:border-blue-400 hover:text-blue-600 transition-all flex items-center justify-center gap-2 text-xxs font-black uppercase"
            {...tourAttr('admin.routines.editor-add-step')}
          >
            <PlusCircle size={14} /> Add Template Step
          </button>
        </div>
      </Card>
    </div>
  );
};

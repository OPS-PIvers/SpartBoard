import React, { useLayoutEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SCHUMANN_DISCOURSE_SEED } from '@/config/talkingToolData';
import { useStorage } from '@/hooks/useStorage';
import { TalkingToolCategoriesEditor } from './TalkingToolCategoriesEditor';
import { BuildingTalkingToolContent, TalkingToolCategory } from '@/types';

interface Props {
  content: BuildingTalkingToolContent | undefined;
  onChange: (next: BuildingTalkingToolContent | undefined) => void;
  /** The stems every building sees today; copied when a building starts its own Arts & Letters set. */
  defaultCategories?: TalkingToolCategory[];
}

const WIDGET = 'talking-tool';

const move = <T,>(list: T[], from: number, to: number): T[] => {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

export const TalkingToolDiscourseEditor: React.FC<Props> = ({
  content,
  onChange,
  defaultCategories = [],
}) => {
  if (!content) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() =>
            onChange({
              starters: [],
              signals: [],
              categories: defaultCategories.map((cat) => ({
                ...cat,
                id: crypto.randomUUID(),
                stems: cat.stems.map((stem) => ({
                  ...stem,
                  id: crypto.randomUUID(),
                })),
              })),
            })
          }
          {...tourFieldAttr(
            'admin.widget-config.field',
            WIDGET,
            'add-stems-set'
          )}
        >
          <Plus className="w-3.5 h-3.5" /> Use Arts & Letters stems
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() =>
            onChange({
              starters: SCHUMANN_DISCOURSE_SEED.starters.map((s) => ({ ...s })),
              signals: SCHUMANN_DISCOURSE_SEED.signals.map((s) => ({ ...s })),
            })
          }
          {...tourFieldAttr('admin.widget-config.field', WIDGET, 'add-set')}
        >
          <Plus className="w-3.5 h-3.5" /> Add a Student Discourse set
        </Button>
      </div>
    );
  }
  if (content.categories !== undefined) {
    return (
      <div className="space-y-4">
        <TalkingToolCategoriesEditor
          categories={content.categories}
          onChange={(categories) => onChange({ ...content, categories })}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => onChange(undefined)}
          {...tourFieldAttr('admin.widget-config.field', WIDGET, 'remove-set')}
        >
          <Trash2 className="w-3.5 h-3.5" /> Remove this set
        </Button>
      </div>
    );
  }
  return (
    <DiscourseSetForm
      content={{
        ...content,
        starters: content.starters ?? [],
        signals: content.signals ?? [],
      }}
      onChange={onChange}
    />
  );
};

const DiscourseSetForm: React.FC<
  Props & { content: BuildingTalkingToolContent }
> = ({ content, onChange }) => {
  const { uploadAdminWorkSymbol } = useStorage();

  // A picture can finish uploading after other edits, so it reads the newest set and handler.
  const latest = useRef({ content, onChange });
  useLayoutEffect(() => {
    latest.current = { content, onChange };
  });

  const setStarters = (starters: BuildingTalkingToolContent['starters']) =>
    onChange({ ...content, starters });
  const setSignals = (signals: BuildingTalkingToolContent['signals']) =>
    onChange({ ...content, signals });

  const setImage = (
    kind: 'signal' | 'starter',
    id: string,
    imageUrl: string
  ) => {
    const { content: now, onChange: emit } = latest.current;
    if (kind === 'signal') {
      emit({
        ...now,
        signals: now.signals.map((s) => (s.id === id ? { ...s, imageUrl } : s)),
      });
    } else {
      emit({
        ...now,
        starters: now.starters.map((s) =>
          s.id === id ? { ...s, imageUrl } : s
        ),
      });
    }
  };

  const pictureButton = (
    kind: 'signal' | 'starter',
    id: string,
    label: string,
    imageUrl: string | undefined,
    sizeClass: string
  ) => (
    <ImagePicker
      layout="button"
      label={label}
      tourScope={{ type: WIDGET, field: `${kind}-image-${id}` }}
      upload={(file) => uploadAdminWorkSymbol(file)}
      onChange={(url) => setImage(kind, id, url)}
      buttonClassName={`flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-brand-blue-light`}
      buttonContent={() =>
        imageUrl ? (
          <img src={imageUrl} alt="" className="h-full w-full object-contain" />
        ) : (
          <ImagePlus className="w-4 h-4" aria-hidden="true" />
        )
      }
    />
  );

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <SettingsLabel as="span">Signal cards</SettingsLabel>
        {content.signals.map((signal, i) => (
          <div key={signal.id} className="flex items-center gap-2">
            {pictureButton(
              'signal',
              signal.id,
              `Choose a picture for ${signal.label || 'this signal'}`,
              signal.imageUrl,
              'h-12 w-12'
            )}
            <TextField
              anchor={tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `signal-label-${signal.id}`
              )}
              value={signal.label}
              onChange={(v) =>
                setSignals(
                  content.signals.map((s) =>
                    s.id === signal.id ? { ...s, label: v } : s
                  )
                )
              }
              placeholder="Signal name"
              size="sm"
              className="flex-1"
            />
            <button
              type="button"
              onClick={() => setSignals(move(content.signals, i, i - 1))}
              disabled={i === 0}
              {...tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `signal-up-${signal.id}`
              )}
              className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 touch-target-expand"
              aria-label="Move signal up"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSignals(move(content.signals, i, i + 1))}
              disabled={i === content.signals.length - 1}
              {...tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `signal-down-${signal.id}`
              )}
              className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 touch-target-expand"
              aria-label="Move signal down"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setSignals(content.signals.filter((s) => s.id !== signal.id))
              }
              {...tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `signal-remove-${signal.id}`
              )}
              className="p-1.5 text-slate-400 hover:text-red-500 touch-target-expand"
              aria-label="Remove signal"
              title="Remove signal"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          onClick={() =>
            setSignals([
              ...content.signals,
              { id: crypto.randomUUID(), label: '' },
            ])
          }
          {...tourFieldAttr('admin.widget-config.field', WIDGET, 'add-signal')}
        >
          <Plus className="w-3.5 h-3.5" /> Add signal
        </Button>
      </div>

      <div className="space-y-2">
        <SettingsLabel as="span">Sentence starters</SettingsLabel>
        {content.starters.map((starter, i) => (
          <div key={starter.id} className="flex items-center gap-2">
            {pictureButton(
              'starter',
              starter.id,
              'Choose a picture for this starter',
              starter.imageUrl,
              'h-10 w-10'
            )}
            <TextField
              anchor={tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `starter-${starter.id}`
              )}
              value={starter.text}
              onChange={(v) =>
                setStarters(
                  content.starters.map((s) =>
                    s.id === starter.id ? { ...s, text: v } : s
                  )
                )
              }
              placeholder="Enter sentence starter"
              size="sm"
              className="flex-1"
            />
            <button
              type="button"
              onClick={() => setStarters(move(content.starters, i, i - 1))}
              disabled={i === 0}
              {...tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `starter-up-${starter.id}`
              )}
              className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 touch-target-expand"
              aria-label="Move starter up"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setStarters(move(content.starters, i, i + 1))}
              disabled={i === content.starters.length - 1}
              {...tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `starter-down-${starter.id}`
              )}
              className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 touch-target-expand"
              aria-label="Move starter down"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setStarters(content.starters.filter((s) => s.id !== starter.id))
              }
              {...tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `starter-remove-${starter.id}`
              )}
              className="p-1.5 text-slate-400 hover:text-red-500 touch-target-expand"
              aria-label="Remove starter"
              title="Remove starter"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          onClick={() =>
            setStarters([
              ...content.starters,
              { id: crypto.randomUUID(), text: '' },
            ])
          }
          {...tourFieldAttr('admin.widget-config.field', WIDGET, 'add-starter')}
        >
          <Plus className="w-3.5 h-3.5" /> Add starter
        </Button>
      </div>

      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => onChange(undefined)}
        {...tourFieldAttr('admin.widget-config.field', WIDGET, 'remove-set')}
      >
        <Trash2 className="w-3.5 h-3.5" /> Remove this set
      </Button>
    </div>
  );
};

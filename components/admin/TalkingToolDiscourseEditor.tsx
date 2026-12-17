import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SCHUMANN_DISCOURSE_SEED } from '@/config/talkingToolData';
import { useStorage } from '@/hooks/useStorage';
import { BuildingTalkingToolContent } from '@/types';

interface Props {
  content: BuildingTalkingToolContent | undefined;
  onChange: (next: BuildingTalkingToolContent | undefined) => void;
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
}) => {
  if (!content) {
    return (
      <Button
        type="button"
        size="sm"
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
    );
  }
  return <DiscourseSetForm content={content} onChange={onChange} />;
};

const DiscourseSetForm: React.FC<
  Props & { content: BuildingTalkingToolContent }
> = ({ content, onChange }) => {
  const { uploadAdminWorkSymbol } = useStorage();
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingPick = useRef<{
    kind: 'signal' | 'starter';
    id: string;
  } | null>(null);

  // An upload can finish after other edits, so it reads the newest set and handler.
  const latest = useRef({ content, onChange });
  useLayoutEffect(() => {
    latest.current = { content, onChange };
  });

  const setStarters = (starters: BuildingTalkingToolContent['starters']) =>
    onChange({ ...content, starters });
  const setSignals = (signals: BuildingTalkingToolContent['signals']) =>
    onChange({ ...content, signals });

  const pickImage = (kind: 'signal' | 'starter', id: string) => {
    pendingPick.current = { kind, id };
    fileRef.current?.click();
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const pick = pendingPick.current;
    e.target.value = '';
    if (!file || !pick) return;
    const signalId = pick.id;
    setError(null);
    setUploadingId(signalId);
    try {
      const imageUrl = await uploadAdminWorkSymbol(file);
      const { content: now, onChange: emit } = latest.current;
      if (pick.kind === 'signal') {
        emit({
          ...now,
          signals: now.signals.map((s) =>
            s.id === signalId ? { ...s, imageUrl } : s
          ),
        });
      } else {
        emit({
          ...now,
          starters: now.starters.map((s) =>
            s.id === signalId ? { ...s, imageUrl } : s
          ),
        });
      }
    } catch {
      setError('That picture did not upload. Try again.');
    } finally {
      setUploadingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* no-tour-anchor: hidden file input, opened by the picture buttons */}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void onFile(e)}
      />

      <div className="space-y-2">
        <SettingsLabel as="span">Signal cards</SettingsLabel>
        {content.signals.map((signal, i) => (
          <div key={signal.id} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => pickImage('signal', signal.id)}
              disabled={uploadingId === signal.id}
              {...tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `signal-image-${signal.id}`
              )}
              className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-brand-blue-light"
              aria-label={`Choose a picture for ${signal.label || 'this signal'}`}
              title="Choose a picture"
            >
              {signal.imageUrl ? (
                <img
                  src={signal.imageUrl}
                  alt=""
                  className="h-full w-full object-contain"
                />
              ) : (
                <ImagePlus className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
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
            <button
              type="button"
              onClick={() => pickImage('starter', starter.id)}
              disabled={uploadingId === starter.id}
              {...tourFieldAttr(
                'admin.widget-config.field',
                WIDGET,
                `starter-image-${starter.id}`
              )}
              className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-brand-blue-light"
              aria-label="Choose a picture for this starter"
              title="Choose a picture"
            >
              {starter.imageUrl ? (
                <img
                  src={starter.imageUrl}
                  alt=""
                  className="h-full w-full object-contain"
                />
              ) : (
                <ImagePlus className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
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

      {error && (
        <p role="alert" className="text-xs font-bold text-red-600">
          {error}
        </p>
      )}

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

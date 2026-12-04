// Working widget Frames and component Pieces at /playground-widgets-dev until the Playground canvas mounts them.

import React, { useState } from 'react';
import { WorkingWidgetFrame } from '@/components/playground/WorkingWidgetFrame';
import {
  ComponentPiece,
  ComponentPieceInspector,
} from '@/components/playground/ComponentPiece';
import { defaultPieceProps } from '@/components/playground/pieceHelpers';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { Toggle } from '@/components/common/Toggle';
import {
  PIECE_MANIFEST,
  PIECE_NAMES,
  type PieceName,
  type PiecePropValue,
} from '@/config/pieceManifest';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import {
  LARGE_SIZE,
  MAXIMIZED_SIZE,
  getWidgetMinSize,
} from '@/config/widgetEnvelopes';
import type { WidgetType } from '@/types';
import type { SketchFixture } from '@/types/sketch';

type SizePreset = 'default' | 'small' | 'large' | 'projector';

interface FrameState {
  id: string;
  name: string;
  widgetType: WidgetType;
  fixture: SketchFixture;
  size: SizePreset;
  showChrome: boolean;
  showSettings: boolean;
}

interface PlacedPiece {
  id: string;
  component: PieceName;
  props: Record<string, PiecePropValue>;
}

const sizeOf = (type: WidgetType, preset: SizePreset) => {
  if (preset === 'small') return getWidgetMinSize(type);
  if (preset === 'large') return LARGE_SIZE;
  if (preset === 'projector') return MAXIMIZED_SIZE;
  return {
    w: WIDGET_DEFAULTS[type].w ?? 400,
    h: WIDGET_DEFAULTS[type].h ?? 400,
  };
};

const search = new URLSearchParams(window.location.search);
const initialSettings = search.get('settings') === '1';

const FIRST_FRAMES: FrameState[] = [
  {
    id: 'quiz',
    name: 'Quiz',
    widgetType: 'quiz',
    fixture: 'typical',
    size: 'default',
    showChrome: true,
    showSettings: false,
  },
  {
    id: 'poll',
    name: 'Poll',
    widgetType: 'poll',
    fixture: 'typical',
    size: 'default',
    showChrome: true,
    showSettings: initialSettings,
  },
];

const FIRST_PIECES: PlacedPiece[] = (
  ['Button', 'IconButton', 'Toggle', 'SegmentedControl', 'SearchField'] as const
).map((name) => ({
  id: `piece-${name}`,
  component: name,
  props: defaultPieceProps(name),
}));

export const PlaygroundWidgetsDevHarness: React.FC = () => {
  const [frames, setFrames] = useState(FIRST_FRAMES);
  const [selectedFrame, setSelectedFrame] = useState<string | null>(null);
  const [enteredFrame, setEnteredFrame] = useState<string | null>(null);
  const [pieces, setPieces] = useState(FIRST_PIECES);
  const [selectedPiece, setSelectedPiece] = useState<string | null>(
    search.get('piece') ?? 'piece-Button'
  );

  const updateFrame = (id: string, next: Partial<FrameState>) =>
    setFrames((all) => all.map((f) => (f.id === id ? { ...f, ...next } : f)));
  const updatePiece = (id: string, props: Record<string, PiecePropValue>) =>
    setPieces((all) => all.map((p) => (p.id === id ? { ...p, props } : p)));
  const addPiece = (name: PieceName) => {
    const id = `piece-${name}-${crypto.randomUUID().slice(0, 8)}`;
    setPieces((all) => [
      ...all,
      { id, component: name, props: defaultPieceProps(name) },
    ]);
    setSelectedPiece(id);
  };
  const piece = pieces.find((p) => p.id === selectedPiece) ?? null;

  return (
    <div className="h-screen [height:100dvh] w-screen flex bg-slate-100 font-sans text-slate-800">
      <main className="flex-1 min-w-0 overflow-auto p-8 pb-16">
        <div className="flex flex-wrap items-start gap-10">
          {frames.map((frame) => {
            const size = sizeOf(frame.widgetType, frame.size);
            const selected = selectedFrame === frame.id;
            return (
              <section key={frame.id} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 pb-2">
                  <span className="text-sm font-bold">{frame.name}</span>
                  <SegmentedControl
                    role="radiogroup"
                    ariaLabel="Fixture"
                    value={frame.fixture}
                    onChange={(fixture) => updateFrame(frame.id, { fixture })}
                    options={[
                      { value: 'empty', label: 'Empty' },
                      { value: 'typical', label: 'Typical' },
                      { value: 'stress', label: 'Stress' },
                    ]}
                  />
                  <SegmentedControl
                    role="radiogroup"
                    ariaLabel="Size"
                    value={frame.size}
                    onChange={(s) => updateFrame(frame.id, { size: s })}
                    options={[
                      { value: 'default', label: 'Default' },
                      { value: 'small', label: 'Small' },
                      { value: 'large', label: 'Large' },
                      { value: 'projector', label: 'Projector' },
                    ]}
                  />
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                    Window
                    <Toggle
                      size="sm"
                      showLabels={false}
                      label="Window"
                      checked={frame.showChrome}
                      onChange={(showChrome) =>
                        updateFrame(frame.id, { showChrome })
                      }
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                    Settings
                    <Toggle
                      size="sm"
                      showLabels={false}
                      label="Settings"
                      checked={frame.showSettings}
                      onChange={(showSettings) =>
                        updateFrame(frame.id, { showSettings })
                      }
                    />
                  </label>
                </div>
                <div
                  className={`self-start ${selected && enteredFrame !== frame.id ? 'outline-2 outline-offset-2 outline-brand-blue-primary' : ''}`}
                >
                  <WorkingWidgetFrame
                    widgetType={frame.widgetType}
                    fixture={frame.fixture}
                    w={size.w}
                    h={size.h}
                    showChrome={frame.showChrome}
                    showSettings={frame.showSettings}
                    onSelect={() => setSelectedFrame(frame.id)}
                    onEnteredChange={(entered) =>
                      setEnteredFrame(entered ? frame.id : null)
                    }
                  />
                </div>
              </section>
            );
          })}
          <section className="flex flex-col gap-2">
            <div className="border-b border-slate-200 pb-2 text-sm font-bold">
              Pieces
            </div>
            <div className="flex flex-col gap-3 bg-white p-5 rounded-2xl border border-slate-200 w-[360px]">
              {pieces.map((p) => {
                const entry = PIECE_MANIFEST[p.component];
                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedPiece(p.id)}
                    className={`rounded-lg p-1 ${selectedPiece === p.id ? 'outline-2 outline-brand-blue-primary' : ''}`}
                    style={{ minHeight: entry.size.h }}
                  >
                    <ComponentPiece
                      piece={p}
                      onPropsChange={(props) => updatePiece(p.id, props)}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </main>
      <aside className="w-80 shrink-0 flex flex-col bg-white border-l border-slate-200">
        <div className="px-4 py-3 text-sm font-bold border-b border-slate-200">
          Pieces
        </div>
        <div className="max-h-[38%] overflow-y-auto pb-2 divide-y divide-slate-100">
          {PIECE_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => addPiece(name)}
              className="w-full text-left px-4 py-2 text-sm hover:bg-slate-50"
            >
              {PIECE_MANIFEST[name].label}
            </button>
          ))}
        </div>
        <div className="px-4 py-3 text-sm font-bold border-y border-slate-200">
          {piece ? PIECE_MANIFEST[piece.component].label : 'Selected piece'}
        </div>
        <div className="flex-1 overflow-y-auto px-4 pb-8">
          {piece && (
            <ComponentPieceInspector
              piece={piece}
              onChange={(props) => updatePiece(piece.id, props)}
            />
          )}
        </div>
      </aside>
    </div>
  );
};

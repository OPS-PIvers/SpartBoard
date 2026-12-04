// DEV-only /playground-unpack-dev: Unpack a working widget and swap its words, until the Playground canvas lands.

import React, { useRef, useState } from 'react';
import { icons } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { Toggle } from '@/components/common/Toggle';
import { CopyPicker } from '@/components/playground/CopyPicker';
import { unpackFrame } from '@/components/playground/unpackFrame';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import type { WidgetType } from '@/types';
import type {
  SketchFixture,
  SketchFrame,
  SketchPiece,
  TextPiece,
} from '@/types/sketch';

const TYPES: { value: WidgetType; label: string }[] = [
  { value: 'poll', label: 'Poll' },
  { value: 'checklist', label: 'Checklist' },
  { value: 'scoreboard', label: 'Scoreboard' },
  { value: 'lunchCount', label: 'Lunch Count' },
  { value: 'quiz', label: 'Quiz' },
];
const FIXTURES: { value: SketchFixture; label: string }[] = [
  { value: 'empty', label: 'Empty' },
  { value: 'typical', label: 'Typical' },
  { value: 'stress', label: 'Stress' },
];
/** Where the grader page puts its widget (WidgetGraderHarness ORIGIN). */
const GRADER_ORIGIN = 120;

const styleClass = (p: SketchPiece): string =>
  Object.values(p.style ?? {}).join(' ');

const PieceIcon: React.FC<{ name: string; className?: string }> = ({
  name,
  className,
}) => {
  const Icon = (icons as Record<string, React.ElementType | undefined>)[name];
  return Icon ? <Icon className={className} /> : null;
};

const prop = (p: Record<string, unknown>, k: string): string | undefined =>
  typeof p[k] === 'string' ? p[k] : undefined;

const RealComponent: React.FC<{
  piece: SketchPiece & { kind: 'component' };
}> = ({ piece }) => {
  const p = piece.props;
  const icon = prop(p, 'icon') ? (
    <PieceIcon name={prop(p, 'icon') ?? ''} className="w-4 h-4" />
  ) : undefined;
  switch (piece.component) {
    case 'Button':
      return (
        <Button
          variant={prop(p, 'variant') as never}
          size={prop(p, 'size') as never}
          shape={prop(p, 'shape') as never}
          icon={icon}
          className="w-full h-full"
        >
          {prop(p, 'label')}
        </Button>
      );
    case 'IconButton':
      return (
        <IconButton
          icon={icon ?? <span />}
          label={prop(p, 'label') ?? ''}
          variant={prop(p, 'variant') as never}
          size={prop(p, 'size') as never}
          shape={prop(p, 'shape') as never}
        />
      );
    case 'Toggle':
      return (
        <Toggle
          checked={p.checked === true}
          onChange={() => undefined}
          size={prop(p, 'size') as never}
          label={prop(p, 'label')}
        />
      );
    case 'SettingsLabel':
      return <SettingsLabel>{prop(p, 'label')}</SettingsLabel>;
    default:
      return (
        <div className="w-full h-full border border-dashed border-slate-400 rounded-sm text-xxs text-slate-500 p-1">
          {piece.component}
        </div>
      );
  }
};

const Pieces: React.FC<{
  pieces: SketchPiece[];
  parentId: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}> = ({ pieces, parentId, selectedId, onSelect }) => (
  <>
    {pieces
      .filter((p) => p.parentId === parentId)
      .sort((a, b) => a.order - b.order)
      .map((p) => {
        const selected = p.id === selectedId;
        const box: React.CSSProperties = {
          position: 'absolute',
          left: p.x,
          top: p.y,
          width: p.w,
          height: p.h,
        };
        const ring = selected ? 'outline-2 outline-brand-blue-primary' : '';
        return (
          <div
            key={p.id}
            style={box}
            className={`${p.kind === 'component' ? '' : styleClass(p)} ${ring} ${p.kind === 'text' ? 'cursor-pointer whitespace-nowrap' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(p.id);
            }}
            data-unpacked-kind={p.kind}
          >
            {p.kind === 'text' && p.text}
            {p.kind === 'icon' && (
              <PieceIcon name={p.icon} className="w-full h-full" />
            )}
            {p.kind === 'component' && <RealComponent piece={p} />}
            <Pieces
              pieces={pieces}
              parentId={p.id}
              selectedId={selectedId}
              onSelect={onSelect}
            />
          </div>
        );
      })}
  </>
);

const describe = (p: SketchPiece): string => {
  if (p.kind === 'component') return `${p.component} · ${p.origin?.file ?? ''}`;
  if (p.kind === 'text') {
    const key =
      p.copy.source === 'new'
        ? 'new copy'
        : `${p.copy.source === 'locale' ? 'locale' : 'Say list'} ${p.copy.key}`;
    return `"${p.text}" · ${key}`;
  }
  if (p.kind === 'icon') return `icon ${p.icon}`;
  return `${p.kind}${p.name ? ` ${p.name}` : ''} · ${styleClass(p) || 'no style'}`;
};

export const PlaygroundUnpackDevHarness: React.FC = () => {
  const initial = new URLSearchParams(window.location.search);
  const [type, setType] = useState<WidgetType>(
    (initial.get('type') as WidgetType | null) ?? 'poll'
  );
  const [fixture, setFixture] = useState<SketchFixture>(
    (initial.get('fixture') as SketchFixture | null) ?? 'typical'
  );
  const [result, setResult] = useState<{
    frame: SketchFrame;
    pieces: SketchPiece[];
  } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const w = WIDGET_DEFAULTS[type]?.w ?? 400;
  const h = WIDGET_DEFAULTS[type]?.h ?? 300;
  const src = `/widget-grader-dev?type=${type}&fixture=${fixture}&w=${w}&h=${h}`;

  const workingFrame: SketchFrame = {
    id: 'working',
    name: TYPES.find((t) => t.value === type)?.label ?? type,
    x: 0,
    y: 0,
    w,
    h,
    content: { kind: 'widget', widgetType: type, fixture },
    showChrome: true,
    showSettings: false,
    sizesDesignedAt: [{ w, h }],
  };

  const unpack = async () => {
    setError(null);
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    try {
      setResult(await unpackFrame(workingFrame, doc));
      setSelectedId(null);
    } catch {
      setError("This widget couldn't be unpacked. Try again.");
    }
  };

  const selected = result?.pieces.find((p) => p.id === selectedId);
  const updateText = (next: Pick<TextPiece, 'text' | 'copy'>) =>
    setResult((r) =>
      r
        ? {
            ...r,
            pieces: r.pieces.map((p) =>
              p.id === selectedId && p.kind === 'text' ? { ...p, ...next } : p
            ),
          }
        : r
    );

  return (
    <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-100 p-4 pb-16 flex flex-col gap-4 font-sans">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          value={type}
          onChange={(v) => {
            setType(v);
            setResult(null);
          }}
          options={TYPES}
          ariaLabel="Widget"
        />
        <SegmentedControl
          value={fixture}
          onChange={(v) => {
            setFixture(v);
            setResult(null);
          }}
          options={FIXTURES}
          ariaLabel="Fixture"
        />
        <Button size="sm" onClick={() => void unpack()} data-testid="unpack">
          Unpack
        </Button>
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>
      <div className="flex flex-wrap items-start gap-6">
        <div
          className="relative overflow-hidden bg-white border border-slate-200"
          style={{ width: w + 40, height: h + 40 }}
        >
          <iframe
            key={src}
            ref={iframeRef}
            src={src}
            title="Working widget"
            scrolling="no"
            style={{
              position: 'absolute',
              left: 20 - GRADER_ORIGIN,
              top: 20 - GRADER_ORIGIN,
              width: w + GRADER_ORIGIN * 2,
              height: h + GRADER_ORIGIN * 2,
              border: 0,
            }}
          />
        </div>
        {result && (
          <div
            className="relative bg-white border border-slate-200"
            style={{ width: result.frame.w + 40, height: result.frame.h + 40 }}
            onClick={() => setSelectedId(null)}
            data-testid="unpacked-frame"
          >
            <div
              className="absolute"
              style={{
                left: 20,
                top: 20,
                width: result.frame.w,
                height: result.frame.h,
              }}
            >
              <Pieces
                pieces={result.pieces}
                parentId={null}
                selectedId={selectedId}
                onSelect={setSelectedId}
              />
            </div>
          </div>
        )}
        {result && (
          <div className="w-80 bg-white border border-slate-200 p-3 flex flex-col gap-3">
            {selected?.kind === 'text' ? (
              <CopyPicker
                text={selected.text}
                copy={selected.copy}
                onChange={updateText}
              />
            ) : (
              <p className="text-xs text-slate-500">
                {selected ? describe(selected) : 'Select a text Piece'}
              </p>
            )}
            <ul
              className="flex flex-col divide-y divide-slate-100 border-t border-slate-100 max-h-[480px] overflow-y-auto text-xxs font-mono text-slate-600"
              data-testid="piece-list"
            >
              {result.pieces.map((p) => (
                <li
                  key={p.id}
                  className={`py-1 break-words ${p.id === selectedId ? 'text-brand-blue-primary' : ''}`}
                >
                  {describe(p)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};

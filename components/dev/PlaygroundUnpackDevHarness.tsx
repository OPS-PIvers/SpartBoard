// DEV-only /playground-unpack-dev: Unpack a working widget and swap its words, until the Playground canvas lands.

import React, { useRef, useState } from 'react';
import { Button } from '@/components/common/Button';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { ComponentPiece } from '@/components/playground/ComponentPiece';
import { lucideIconByName } from '@/components/playground/pieceHelpers';
import { WorkingWidgetFrame } from '@/components/playground/WorkingWidgetFrame';
import { workingWidgetFrameSize } from '@/components/playground/workingWidget/frameParams';
import { CopyPicker } from '@/components/playground/CopyPicker';
import { unpackFrame } from '@/components/playground/unpackFrame';
import { textContent } from '@/components/playground/pieceStyle';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { pieceStyleProps } from '@/utils/pieceStyle';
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
const styleClass = (p: SketchPiece): string =>
  Object.values(p.style ?? {}).join(' ');

const PieceIcon: React.FC<{ name: string; className?: string }> = ({
  name,
  className,
}) => {
  const icon = lucideIconByName(name);
  return icon ? React.createElement(icon, { className }) : null;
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
        const look = pieceStyleProps(
          p.kind === 'component' ? undefined : p.style
        );
        const box: React.CSSProperties = {
          ...look.style,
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
            className={`${look.className} ${ring} ${p.kind === 'text' ? 'cursor-pointer' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(p.id);
            }}
            data-unpacked-kind={p.kind}
          >
            {p.kind === 'text' && textContent(p)}
            {p.kind === 'icon' && (
              <PieceIcon name={p.icon} className="w-full h-full" />
            )}
            {p.kind === 'component' && <ComponentPiece piece={p} />}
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
  const page = workingWidgetFrameSize({
    w,
    h,
    showChrome: true,
    showSettings: false,
  });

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
      const out = await unpackFrame(workingFrame, doc);
      setResult({
        frame: { ...workingFrame, w: page.w, h: page.h },
        pieces: out.pieces,
      });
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
        <div style={{ width: page.w, height: page.h }}>
          <WorkingWidgetFrame
            key={`${type}-${fixture}`}
            ref={iframeRef}
            widgetType={type}
            fixture={fixture}
            w={w}
            h={h}
            showChrome
            showSettings={false}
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
              className="absolute [container-type:size]"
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
                key={selected.id}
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

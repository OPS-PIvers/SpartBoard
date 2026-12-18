import React, { useId } from 'react';
import {
  AlertTriangle,
  Check,
  Flag,
  Gauge,
  Play,
  School,
  Users,
} from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import type { LearningModule } from '@/config/professionalLearningModules';
import {
  FINISH,
  MAP_CARD_H,
  MAP_CARD_W,
  mapRows,
  routeLines,
  type PathLine,
  type PathNextKind,
  type PathNode,
  type PathNodeState,
  type RouteLine,
} from '@/config/professionalLearningPaths';
import { hoursText } from '@/config/professionalLearningDelivery';

interface Props {
  nodes: readonly PathNode[];
  modules: ReadonlyMap<string, LearningModule>;
  positionName: (id: string) => string;
  stateOf?: (nodeId: string) => PathNodeState;
  /** A short warning shown on a module's card. */
  issueOf?: (node: PathNode) => string;
  /** Replaces a card's hours and Parts line. */
  metaOf?: (node: PathNode) => string;
  selectedId?: string;
  /** Makes each card a button that selects it. */
  onSelect?: (nodeId: string) => void;
  cardAttrs?: (index: number) => TourAnchorAttrs;
  /** A card-sized control shown in its own row above Finish. */
  addTile?: React.ReactNode;
  /** Replaces each line's label with a control, e.g. to add a module there. */
  lineControl?: (
    line: PathLine,
    route: RouteLine | null,
    active: boolean
  ) => React.ReactNode;
}

const CARD_W = MAP_CARD_W;
const CARD_H = MAP_CARD_H;
const GAP_X = 20;
const ROW_GAP = 76;
const MARK_W = 104;
const MARK_H = 34;
const PAD = 20;
const CHIP_H = 24;
const CHIP_GAP = 8;
const CHIP_MAX = 170;
/** How far below a card its route chips sit, to their middle. */
const BAND = 30;

const KIND: Record<
  Exclude<PathNextKind, 'go'>,
  { Icon: typeof Gauge; label: string }
> = {
  score: { Icon: Gauge, label: 'Routes by score' },
  position: { Icon: Users, label: 'Routes by position' },
  level: { Icon: School, label: 'Routes by building level' },
};

const CARD_STATE: Record<PathNodeState | 'plain', string> = {
  plain: 'border-slate-200',
  done: 'border-emerald-300 bg-emerald-50',
  current: 'border-brand-blue-primary ring-2 ring-brand-blue-primary/20',
  ahead: 'border-slate-200',
  'off-route': 'border-slate-200 opacity-50',
};

interface Edge {
  d: string;
  route: RouteLine | null;
  line: PathLine;
  lx: number;
  ly: number;
  lw: number;
  from: string;
}

/** The path drawn as a map: Start, each row of modules, the routes between them, then Finish (L20, L21). */
export const PathMap: React.FC<Props> = ({
  nodes,
  modules,
  positionName,
  stateOf,
  issueOf,
  metaOf,
  selectedId,
  onSelect,
  cardAttrs,
  addTile,
  lineControl,
}) => {
  const arrowId = useId();
  const plus = lineControl !== undefined;
  // A label's chip width, estimated from its text; a bare line gets a small round button.
  const chipW = (r: RouteLine) =>
    r.label
      ? Math.min(CHIP_MAX, Math.round(r.label.length * 6.2) + (plus ? 40 : 20))
      : plus
        ? CHIP_H
        : 0;
  const linesOf = new Map(
    nodes.map((n) => [n.id, routeLines(n, modules, positionName)])
  );
  const bandW = (id: string) => {
    const ws = (linesOf.get(id) ?? []).map(chipW).filter((w) => w > 0);
    return (
      ws.reduce((a, b) => a + b, 0) + Math.max(0, ws.length - 1) * CHIP_GAP
    );
  };
  const slotW = (id: string) => Math.max(CARD_W, bandW(id));

  const rows = mapRows(nodes);
  const rowWidth = (row: readonly PathNode[]) =>
    row.reduce((a, n) => a + slotW(n.id), 0) + (row.length - 1) * GAP_X;
  const widest = Math.max(CARD_W, ...rows.map(rowWidth));
  const width = widest + PAD * 2;
  const centerX = width / 2;
  const index = new Map(nodes.map((n, i) => [n.id, i]));

  const pos = new Map<string, { x: number; y: number }>();
  let y = PAD + MARK_H + ROW_GAP;
  for (const row of rows) {
    let x = (width - rowWidth(row)) / 2;
    for (const node of row) {
      const w = slotW(node.id);
      pos.set(node.id, { x: x + (w - CARD_W) / 2, y });
      x += w + GAP_X;
    }
    y += CARD_H + ROW_GAP;
  }
  const addY = addTile ? y : null;
  if (addTile) y += CARD_H + ROW_GAP;
  const finishY = y;
  const height = finishY + MARK_H + PAD;

  const bend = (sx: number, sy: number, tx: number, ty: number) => {
    const c = Math.max(20, (ty - sy) / 2);
    return `C ${sx} ${sy + c}, ${tx} ${ty - c}, ${tx} ${ty - 2}`;
  };
  const curve = (sx: number, sy: number, tx: number, ty: number) =>
    `M ${sx} ${sy} ${bend(sx, sy, tx, ty)}`;

  const edges: Edge[] = [];
  const first = nodes[0] ? pos.get(nodes[0].id) : undefined;
  if (first) {
    const tx = first.x + CARD_W / 2;
    edges.push({
      d: curve(centerX, PAD + MARK_H, tx, first.y),
      route: null,
      line: { from: null, outlet: 'to' },
      lx: (centerX + tx) / 2,
      ly: (PAD + MARK_H + first.y) / 2,
      lw: CHIP_MAX,
      from: '',
    });
  }
  for (const node of nodes) {
    const at = pos.get(node.id);
    if (!at) continue;
    const ends = (linesOf.get(node.id) ?? [])
      .map((line) => {
        const target = line.to === FINISH ? undefined : pos.get(line.to);
        return {
          line,
          w: chipW(line),
          tx: target ? target.x + CARD_W / 2 : centerX,
          ty: target ? target.y : finishY,
        };
      })
      .sort((a, b) => a.tx - b.tx);
    const sy = at.y + CARD_H;
    const total = bandW(node.id);
    let cx = at.x + CARD_W / 2 - total / 2;
    for (const { line, w, tx, ty } of ends) {
      if (w === 0) {
        edges.push({
          d: curve(at.x + CARD_W / 2, sy, tx, ty),
          route: line,
          line: { from: node.id, outlet: line.outlet },
          lx: 0,
          ly: 0,
          lw: 0,
          from: node.id,
        });
        continue;
      }
      // The line drops to its chip just under the card, then on to where it leads.
      const chipX = cx + w / 2;
      cx += w + CHIP_GAP;
      const sx = Math.min(Math.max(chipX, at.x + 14), at.x + CARD_W - 14);
      const top = sy + BAND - CHIP_H / 2;
      const bottom = sy + BAND + CHIP_H / 2;
      edges.push({
        d: `M ${sx} ${sy} C ${sx} ${sy + 8}, ${chipX} ${top - 8}, ${chipX} ${top} L ${chipX} ${bottom} ${bend(chipX, bottom, tx, ty)}`,
        route: line,
        line: { from: node.id, outlet: line.outlet },
        lx: chipX,
        ly: sy + BAND,
        lw: w,
        from: node.id,
      });
    }
  }

  const marker = (
    label: string,
    top: number,
    Icon: typeof Flag,
    tone: string
  ) => (
    <div
      className={`absolute flex items-center justify-center gap-1.5 rounded-full text-sm font-semibold shadow-xs ${tone}`}
      style={{ left: centerX - MARK_W / 2, top, width: MARK_W, height: MARK_H }}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </div>
  );

  return (
    <div className="overflow-x-auto">
      <div className="relative mx-auto" style={{ width, height }}>
        <svg
          aria-hidden
          className="absolute inset-0"
          width={width}
          height={height}
        >
          <defs>
            {(['plain', 'on'] as const).map((tone) => (
              <marker
                key={tone}
                id={`${arrowId}-${tone}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path
                  d="M 0 0 L 10 5 L 0 10 z"
                  className={
                    tone === 'on' ? 'fill-brand-blue-primary' : 'fill-slate-400'
                  }
                />
              </marker>
            ))}
          </defs>
          {edges.map((e, i) => {
            const on = selectedId !== undefined && e.from === selectedId;
            return (
              <path
                key={i}
                d={e.d}
                fill="none"
                strokeWidth={on ? 2 : 1.5}
                className={
                  on ? 'stroke-brand-blue-primary' : 'stroke-slate-300'
                }
                markerEnd={`url(#${arrowId}-${on ? 'on' : 'plain'})`}
              />
            );
          })}
        </svg>

        {marker(
          'Start',
          PAD,
          Play,
          'border border-slate-300 bg-white text-slate-700'
        )}

        {edges.map((e, i) => {
          const on = selectedId !== undefined && e.from === selectedId;
          if (lineControl) {
            return (
              <div
                key={i}
                className="absolute flex -translate-x-1/2 -translate-y-1/2 justify-center"
                style={{ left: e.lx, top: e.ly, maxWidth: e.lw }}
              >
                {lineControl(e.line, e.route, on)}
              </div>
            );
          }
          if (!e.route?.label) return null;
          return (
            <span
              key={i}
              title={e.route.full}
              className={`absolute -translate-x-1/2 -translate-y-1/2 truncate rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-4 ${
                on
                  ? 'border-brand-blue-primary/40 bg-brand-blue-lighter text-brand-blue-dark'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
              style={{ left: e.lx, top: e.ly, maxWidth: e.lw }}
            >
              {e.route.label}
            </span>
          );
        })}

        {nodes.map((node) => {
          const at = pos.get(node.id);
          if (!at) return null;
          const i = index.get(node.id) ?? 0;
          const m = modules.get(node.moduleId);
          const title = m ? m.title || 'Untitled module' : 'Removed module';
          const state = stateOf?.(node.id);
          const issue = issueOf?.(node) ?? '';
          const kind = node.next.kind === 'go' ? null : KIND[node.next.kind];
          const selected = node.id === selectedId;
          const meta = metaOf
            ? metaOf(node)
            : m
              ? `${hoursText(m.hours)} · ${m.parts.length} ${m.parts.length === 1 ? 'Part' : 'Parts'}`
              : '';
          const body = (
            <>
              <span className="line-clamp-2 text-left text-sm font-semibold leading-5 text-slate-900">
                {title}
              </span>
              <span className="mt-auto flex min-w-0 items-center gap-1.5 text-xs">
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    state === 'done'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-brand-blue-lighter text-brand-blue-primary'
                  }`}
                >
                  {state === 'done' ? <Check className="h-3 w-3" /> : i + 1}
                </span>
                {issue ? (
                  <>
                    <AlertTriangle
                      className="h-3.5 w-3.5 shrink-0 text-amber-600"
                      aria-hidden
                    />
                    <span className="truncate font-medium text-amber-700">
                      {issue}
                    </span>
                  </>
                ) : (
                  <span className="truncate text-slate-600">{meta}</span>
                )}
                {kind && (
                  <kind.Icon
                    className="ml-auto h-4 w-4 shrink-0 text-brand-blue-primary"
                    aria-label={kind.label}
                  />
                )}
              </span>
            </>
          );
          const cls = `absolute flex flex-col gap-2 rounded-xl border bg-white p-3 shadow-xs transition-shadow ${
            issue && !selected
              ? 'border-amber-300'
              : CARD_STATE[state ?? 'plain']
          } ${selected ? 'border-brand-blue-primary ring-2 ring-brand-blue-primary/30' : ''}`;
          const style = {
            left: at.x,
            top: at.y,
            width: CARD_W,
            height: CARD_H,
          };
          return onSelect ? (
            <button
              key={node.id}
              type="button"
              aria-pressed={selected}
              aria-label={`Module ${i + 1}: ${title}`}
              title={title}
              onClick={() => onSelect(node.id)}
              className={`${cls} hover:shadow-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary`}
              style={style}
              {...cardAttrs?.(i)}
            >
              {body}
            </button>
          ) : (
            <div key={node.id} className={cls} style={style} title={title}>
              <span className="sr-only">{`Module ${i + 1}: `}</span>
              {body}
            </div>
          );
        })}

        {addTile && addY !== null && (
          <div
            className="absolute"
            style={{
              left: centerX - CARD_W / 2,
              top: addY,
              width: CARD_W,
              height: CARD_H,
            }}
          >
            {addTile}
          </div>
        )}

        {marker('Finish', finishY, Flag, 'bg-brand-blue-primary text-white')}
      </div>
    </div>
  );
};

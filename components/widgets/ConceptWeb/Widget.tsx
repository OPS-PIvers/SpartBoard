import React, { useRef, useState, useMemo } from 'react';
import {
  useDashboardActions,
  useGlobalStyle,
  useIsActiveBoardReadOnly,
} from '@/context/dashboardCanvasStore';
import {
  WidgetComponentProps,
  ConceptWebConfig,
  ConceptNode,
  ConceptEdge,
} from '@/types';
import { Trash2 } from 'lucide-react';
import { getFontClass, hexToRgba } from '@/utils/styles';
import { tourAttr } from '@/config/tourAnchors';

// Keeps a node's box fully inside the 0-100% container so it can never drift out of view.
const clampNodePosition = (
  x: number,
  y: number,
  width: number,
  height: number
) => ({
  x: Math.max(0, Math.min(100 - width, x)),
  y: Math.max(0, Math.min(100 - height, y)),
});

export const ConceptWebWidget: React.FC<WidgetComponentProps> = ({
  widget,
  isStudentView,
}) => {
  const { updateWidget, bringToFront } = useDashboardActions();
  const isActiveBoardReadOnly = useIsActiveBoardReadOnly();
  const globalStyle = useGlobalStyle();
  // Treat substitute / view-only boards the same as the student view —
  // both modes want the diagram visible but uneditable. Promote a single
  // `isReadOnly` flag so the existing student-view guards extend cleanly.
  const isReadOnly = (isStudentView ?? false) || isActiveBoardReadOnly;
  const config = widget.config as ConceptWebConfig;
  const nodes = useMemo(() => config.nodes ?? [], [config.nodes]);
  const edges = useMemo(() => config.edges ?? [], [config.edges]);

  const containerRef = useRef<HTMLDivElement>(null);

  // --- LOCAL DRAG STATE (Nodes) ---
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [activeNodePos, setActiveNodePos] = useState<{
    x: number;
    y: number;
  } | null>(null);

  // --- LOCAL RESIZE STATE ---
  const [resizingNodeId, setResizingNodeId] = useState<string | null>(null);
  const [resizingNodeDim, setResizingNodeDim] = useState<{
    w: number;
    h: number;
  } | null>(null);

  // --- LOCAL DRAW LINE STATE (Edges) ---
  const [drawingFromId, setDrawingFromId] = useState<string | null>(null);
  const [drawingLineEnd, setDrawingLineEnd] = useState<{
    x: number;
    y: number;
  } | null>(null);

  // rAF batching refs for drag and resize performance
  const dragRafRef = useRef<number | null>(null);
  const dragPosRef = useRef<{ x: number; y: number } | null>(null);
  const dragPointerIdRef = useRef<number | null>(null);
  const resizeRafRef = useRef<number | null>(null);
  const resizeDimRef = useRef<{ w: number; h: number } | null>(null);
  const resizePointerIdRef = useRef<number | null>(null);

  // Default dimensions
  const DEFAULT_WIDTH = config.defaultNodeWidth ?? 15;
  const DEFAULT_HEIGHT = config.defaultNodeHeight ?? 15;
  const cardColor = config.cardColor ?? '#ffffff';
  const cardOpacity = config.cardOpacity ?? 1;

  const handleAddNode = () => {
    if (isReadOnly) return;

    // Add some random offset so they don't stack perfectly (in percentages)
    const offsetX = Math.random() * 5 - 2.5;
    const offsetY = Math.random() * 5 - 2.5;

    const newNode: ConceptNode = {
      id: crypto.randomUUID(),
      text: '',
      x: 50 - DEFAULT_WIDTH / 2 + offsetX,
      y: 50 - DEFAULT_HEIGHT / 2 + offsetY,
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      bgColor: '#fdf0d5',
    };

    updateWidget(widget.id, {
      config: {
        ...config,
        nodes: [...nodes, newNode],
      },
    });
  };

  const handleNodeTextChange = (id: string, text: string) => {
    if (isReadOnly) return;
    const updated = nodes.map((n) => (n.id === id ? { ...n, text } : n));
    updateWidget(widget.id, { config: { ...config, nodes: updated } });
  };

  const handleDeleteNode = (id: string) => {
    if (isReadOnly) return;
    const remainingNodes = nodes.filter((n) => n.id !== id);
    const remainingEdges = edges.filter(
      (e) => e.sourceNodeId !== id && e.targetNodeId !== id
    );
    updateWidget(widget.id, {
      config: { ...config, nodes: remainingNodes, edges: remainingEdges },
    });
  };

  const handleDeleteEdge = (e: React.MouseEvent, id: string) => {
    if (isReadOnly) return;
    e.stopPropagation();
    const remainingEdges = edges.filter((edge) => edge.id !== id);
    updateWidget(widget.id, {
      config: { ...config, edges: remainingEdges },
    });
  };

  // --- DRAG NODE HANDLERS ---
  const handleNodePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    node: ConceptNode
  ) => {
    if (isReadOnly) return;
    const target = e.target as HTMLElement;
    if (
      target.tagName.toLowerCase() === 'textarea' ||
      target.closest('button') ||
      target.closest('.handle') ||
      target.closest('.resize-handle')
    ) {
      return;
    }
    bringToFront(widget.id);
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragPosRef.current = { x: node.x, y: node.y };
    dragPointerIdRef.current = e.pointerId;
    setActiveNodeId(node.id);
    setActiveNodePos({ x: node.x, y: node.y });
  };

  const handleNodePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      !activeNodeId ||
      isReadOnly ||
      !dragPosRef.current ||
      !containerRef.current ||
      e.pointerId !== dragPointerIdRef.current
    )
      return;
    e.stopPropagation();

    const pos = dragPosRef.current;
    const rect = containerRef.current.getBoundingClientRect();
    const movementXPct = (e.movementX / rect.width) * 100;
    const movementYPct = (e.movementY / rect.height) * 100;

    const draggedNode = nodes.find((n) => n.id === activeNodeId);
    const clamped = clampNodePosition(
      pos.x + movementXPct,
      pos.y + movementYPct,
      draggedNode?.width ?? DEFAULT_WIDTH,
      draggedNode?.height ?? DEFAULT_HEIGHT
    );
    pos.x = clamped.x;
    pos.y = clamped.y;

    if (dragRafRef.current !== null) return;
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = null;
      if (dragPosRef.current) {
        setActiveNodePos({ ...dragPosRef.current });
      }
    });
  };

  const handleNodePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      !activeNodeId ||
      isReadOnly ||
      !dragPosRef.current ||
      e.pointerId !== dragPointerIdRef.current
    )
      return;
    e.stopPropagation();
    e.currentTarget.releasePointerCapture(e.pointerId);

    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }

    const draggedNode = nodes.find((n) => n.id === activeNodeId);
    const finalPos = clampNodePosition(
      dragPosRef.current.x,
      dragPosRef.current.y,
      draggedNode?.width ?? DEFAULT_WIDTH,
      draggedNode?.height ?? DEFAULT_HEIGHT
    );
    dragPosRef.current = null;
    dragPointerIdRef.current = null;

    const updated = nodes.map((n) =>
      n.id === activeNodeId ? { ...n, x: finalPos.x, y: finalPos.y } : n
    );
    updateWidget(widget.id, { config: { ...config, nodes: updated } });

    setActiveNodeId(null);
    setActiveNodePos(null);
  };

  // --- RESIZE HANDLERS ---
  const handleResizePointerDown = (
    e: React.PointerEvent<HTMLElement>,
    node: ConceptNode
  ) => {
    if (isReadOnly) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeDimRef.current = {
      w: node.width ?? DEFAULT_WIDTH,
      h: node.height ?? DEFAULT_HEIGHT,
    };
    resizePointerIdRef.current = e.pointerId;
    setResizingNodeId(node.id);
    setResizingNodeDim({
      w: node.width ?? DEFAULT_WIDTH,
      h: node.height ?? DEFAULT_HEIGHT,
    });
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (
      !resizingNodeId ||
      isReadOnly ||
      !resizeDimRef.current ||
      !containerRef.current ||
      e.pointerId !== resizePointerIdRef.current
    )
      return;
    e.stopPropagation();

    const dim = resizeDimRef.current;
    const rect = containerRef.current.getBoundingClientRect();
    const movementXPct = (e.movementX / rect.width) * 100;
    const movementYPct = (e.movementY / rect.height) * 100;

    const resizedNode = nodes.find((n) => n.id === resizingNodeId);
    // Heal x/y the same way displayNodes does — a legacy out-of-bounds
    // raw x/y would otherwise yield a negative maxW/maxH that collapses
    // the node to the size floor on touch.
    const healedPos = resizedNode
      ? clampNodePosition(
          resizedNode.x,
          resizedNode.y,
          resizedNode.width ?? DEFAULT_WIDTH,
          resizedNode.height ?? DEFAULT_HEIGHT
        )
      : { x: 0, y: 0 };
    const maxW = 100 - healedPos.x;
    const maxH = 100 - healedPos.y;
    dim.w = Math.max(5, Math.min(maxW, dim.w + movementXPct));
    dim.h = Math.max(5, Math.min(maxH, dim.h + movementYPct));

    if (resizeRafRef.current !== null) return;
    resizeRafRef.current = requestAnimationFrame(() => {
      resizeRafRef.current = null;
      if (resizeDimRef.current) {
        setResizingNodeDim({ ...resizeDimRef.current });
      }
    });
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (
      !resizingNodeId ||
      isReadOnly ||
      !resizeDimRef.current ||
      e.pointerId !== resizePointerIdRef.current
    )
      return;
    e.stopPropagation();
    e.currentTarget.releasePointerCapture(e.pointerId);

    if (resizeRafRef.current !== null) {
      cancelAnimationFrame(resizeRafRef.current);
      resizeRafRef.current = null;
    }

    const finalDim = { ...resizeDimRef.current };
    resizeDimRef.current = null;
    resizePointerIdRef.current = null;

    const updated = nodes.map((n) =>
      n.id === resizingNodeId
        ? { ...n, width: finalDim.w, height: finalDim.h }
        : n
    );
    updateWidget(widget.id, { config: { ...config, nodes: updated } });

    setResizingNodeId(null);
    setResizingNodeDim(null);
  };

  // --- DRAW EDGE HANDLERS ---
  const handleHandlePointerDown = (
    e: React.PointerEvent<HTMLElement>,
    nodeId: string
  ) => {
    if (isReadOnly) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrawingFromId(nodeId);

    const rect = containerRef.current?.getBoundingClientRect();
    if (rect) {
      setDrawingLineEnd({
        x: ((e.clientX - rect.left) / rect.width) * 100,
        y: ((e.clientY - rect.top) / rect.height) * 100,
      });
    }
  };

  const handleHandlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!drawingFromId || isReadOnly) return;
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect) {
      setDrawingLineEnd({
        x: ((e.clientX - rect.left) / rect.width) * 100,
        y: ((e.clientY - rect.top) / rect.height) * 100,
      });
    }
  };

  const handleHandlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!drawingFromId || isReadOnly) return;
    e.stopPropagation();
    e.currentTarget.releasePointerCapture(e.pointerId);

    // Hide the drawing elements temporarily to let elementFromPoint find the node beneath
    const svgElement = containerRef.current?.querySelector('svg');
    if (svgElement) svgElement.style.pointerEvents = 'none';

    // Also hide the active handle
    const activeHandle = e.target as HTMLElement;
    const oldDisplay = activeHandle.style.display;
    activeHandle.style.display = 'none';

    const droppedOn = document.elementFromPoint(e.clientX, e.clientY);
    const targetNodeElement = droppedOn?.closest(
      '[data-node-id]'
    ) as HTMLElement | null;

    if (svgElement) svgElement.style.pointerEvents = '';
    activeHandle.style.display = oldDisplay;

    if (targetNodeElement) {
      const targetNodeId = targetNodeElement.getAttribute('data-node-id');
      if (targetNodeId && targetNodeId !== drawingFromId) {
        const exists = edges.some(
          (edge) =>
            edge.sourceNodeId === drawingFromId &&
            edge.targetNodeId === targetNodeId
        );
        if (!exists) {
          const newEdge: ConceptEdge = {
            id: crypto.randomUUID(),
            sourceNodeId: drawingFromId,
            targetNodeId,
            lineStyle: 'solid',
          };
          updateWidget(widget.id, {
            config: { ...config, edges: [...edges, newEdge] },
          });
        }
      }
    }

    setDrawingFromId(null);
    setDrawingLineEnd(null);
  };

  const displayNodes = useMemo(() => {
    return nodes.map((n) => {
      let node = n;
      if (n.id === activeNodeId && activeNodePos) {
        node = { ...node, x: activeNodePos.x, y: activeNodePos.y };
      }
      if (n.id === resizingNodeId && resizingNodeDim) {
        node = { ...node, width: resizingNodeDim.w, height: resizingNodeDim.h };
      }
      // Heal a node persisted out of bounds before the drag/resize clamp existed.
      const width = Math.min(node.width ?? DEFAULT_WIDTH, 100);
      const height = Math.min(node.height ?? DEFAULT_HEIGHT, 100);
      const { x, y } = clampNodePosition(node.x, node.y, width, height);
      return { ...node, x, y, width, height };
    });
  }, [
    nodes,
    activeNodeId,
    activeNodePos,
    resizingNodeId,
    resizingNodeDim,
    DEFAULT_WIDTH,
    DEFAULT_HEIGHT,
  ]);

  const sourceDrawNode = useMemo(() => {
    if (!drawingFromId) return null;
    return displayNodes.find((n) => n.id === drawingFromId);
  }, [drawingFromId, displayNodes]);

  const fontClassName = useMemo(
    () => getFontClass(config.fontFamily ?? 'global', globalStyle.fontFamily),
    [config.fontFamily, globalStyle.fontFamily]
  );

  return (
    <div
      className={`relative w-full h-full overflow-hidden rounded-(--window-radius,0px) select-none ${fontClassName}`}
      style={{ backgroundColor: hexToRgba(cardColor, cardOpacity) }}
    >
      {!isReadOnly && (
        <div
          className="absolute top-0 left-0 z-20 flex pointer-events-none"
          style={{ padding: 'min(8px, 2cqmin) min(8px, 2cqmin) 0' }}
        >
          <button
            {...tourAttr('concept-web.add-node', widget.id, widget.type)}
            className="bg-white border border-slate-300 rounded-sm shadow-xs font-medium text-slate-700 hover:bg-slate-50 pointer-events-auto"
            style={{
              padding: 'min(4px, 1cqmin) min(12px, 3cqmin)',
              fontSize: 'calc(min(14px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
            onClick={handleAddNode}
          >
            + Add Node
          </button>
        </div>
      )}

      <div ref={containerRef} className="absolute inset-0">
        <svg
          className="absolute inset-0 z-0 pointer-events-none w-full h-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <defs>
            <marker
              id={`arrowhead-${widget.id}`}
              markerWidth="10"
              markerHeight="7"
              refX="9"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 10 3.5, 0 7" fill="#94a3b8" />
            </marker>
          </defs>

          {edges.map((edge) => {
            const source = displayNodes.find((n) => n.id === edge.sourceNodeId);
            const target = displayNodes.find((n) => n.id === edge.targetNodeId);
            if (!source || !target) return null;

            const sourceW = source.width ?? DEFAULT_WIDTH;
            const sourceH = source.height ?? DEFAULT_HEIGHT;
            const targetW = target.width ?? DEFAULT_WIDTH;
            const targetH = target.height ?? DEFAULT_HEIGHT;

            const x1 = source.x + sourceW / 2;
            const y1 = source.y + sourceH / 2;
            const x2 = target.x + targetW / 2;
            const y2 = target.y + targetH / 2;

            return (
              <path
                key={edge.id}
                d={`M ${x1} ${y1} L ${x2} ${y2}`}
                stroke="#94a3b8"
                strokeWidth="0.5"
                strokeDasharray={edge.lineStyle === 'dashed' ? '5,5' : 'none'}
                markerEnd={`url(#arrowhead-${widget.id})`}
                className="pointer-events-auto cursor-pointer hover:stroke-rose-400 transition-colors"
                onClick={(e) => handleDeleteEdge(e, edge.id)}
              >
                {!isReadOnly && <title>Click to delete edge</title>}
              </path>
            );
          })}

          {sourceDrawNode && drawingLineEnd && (
            <path
              d={`M ${sourceDrawNode.x + (sourceDrawNode.width ?? DEFAULT_WIDTH) / 2} ${sourceDrawNode.y + (sourceDrawNode.height ?? DEFAULT_HEIGHT) / 2} L ${drawingLineEnd.x} ${drawingLineEnd.y}`}
              stroke="#94a3b8"
              strokeWidth="0.5"
              strokeDasharray="5,5"
              markerEnd={`url(#arrowhead-${widget.id})`}
              className="opacity-50 pointer-events-none"
            />
          )}
        </svg>

        {displayNodes.map((node) => {
          const w = node.width ?? DEFAULT_WIDTH;
          const h = node.height ?? DEFAULT_HEIGHT;

          return (
            <div
              key={node.id}
              data-node-id={node.id}
              onPointerDown={(e) => handleNodePointerDown(e, node)}
              onPointerMove={handleNodePointerMove}
              onPointerUp={handleNodePointerUp}
              onPointerCancel={handleNodePointerUp}
              className="absolute z-10 flex flex-col items-center justify-center shadow-xs border border-slate-300 rounded-[1cqmin] cursor-grab active:cursor-grabbing p-[1cqmin] group"
              style={{
                left: `${node.x}%`,
                top: `${node.y}%`,
                width: `${w}%`,
                height: `${h}%`,
                backgroundColor: node.bgColor,
                fontFamily: 'inherit',
                containerType: 'size',
                touchAction: 'none',
              }}
            >
              {/* no-tour-anchor: one per node, the tour points at Add Node instead */}
              <textarea
                className="w-full h-full text-center bg-transparent border-none resize-none focus:outline-hidden focus:ring-(--ring-width) focus:ring-slate-400 font-medium text-slate-800 leading-tight"
                style={
                  {
                    borderRadius: '0.5cqmin',
                    padding: '0.5cqmin',
                    fontSize:
                      'calc(clamp(12px, 15cqmin, 48px) * var(--widget-text-scale, 1))',
                    '--ring-width': '0.2cqmin',
                  } as React.CSSProperties
                }
                value={node.text}
                onChange={(e) => handleNodeTextChange(node.id, e.target.value)}
                placeholder="Idea..."
                readOnly={isReadOnly}
              />

              {!isReadOnly && (
                <>
                  {/* no-tour-anchor: per-node delete, never a tour step */}
                  <button
                    type="button"
                    className="absolute bg-white border border-slate-200 text-rose-500 opacity-0 hover:bg-rose-50 hover:text-rose-600 transition-opacity focus:opacity-100 group-hover:opacity-100"
                    style={{
                      top: 'max(-4px, -1cqmin)',
                      right: 'max(-4px, -1cqmin)',
                      padding: 'min(4px, 1cqmin)',
                      borderRadius: '9999px',
                    }}
                    onClick={() => handleDeleteNode(node.id)}
                    title="Delete Node"
                    aria-label="Delete node"
                  >
                    <Trash2
                      style={{
                        width: 'min(16px, 4cqmin)',
                        height: 'min(16px, 4cqmin)',
                      }}
                    />
                  </button>

                  {/* no-tour-anchor: per-node link handle, dragged not clicked */}
                  <button
                    type="button"
                    className="handle absolute bg-white border border-slate-300 cursor-crosshair text-slate-400 hover:text-indigo-500 hover:border-indigo-400 transition-colors shadow-xs"
                    style={{
                      bottom: 'max(-4px, -1cqmin)',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      padding: 'min(4px, 1cqmin)',
                      borderRadius: '9999px',
                      touchAction: 'none',
                    }}
                    onPointerDown={(e) => handleHandlePointerDown(e, node.id)}
                    onPointerMove={handleHandlePointerMove}
                    onPointerUp={handleHandlePointerUp}
                    onPointerCancel={handleHandlePointerUp}
                    title="Drag to connect"
                    aria-label="Drag to connect"
                  >
                    <div
                      className="rounded-full bg-current pointer-events-none"
                      style={{
                        width: 'min(8px, 2cqmin)',
                        height: 'min(8px, 2cqmin)',
                      }}
                    />
                  </button>

                  <div
                    className="resize-handle absolute bottom-0 right-0 cursor-nwse-resize text-slate-300 hover:text-indigo-500 transition-colors"
                    style={{
                      padding: 'min(4px, 1cqmin)',
                      touchAction: 'none',
                    }}
                    onPointerDown={(e) => handleResizePointerDown(e, node)}
                    onPointerMove={handleResizePointerMove}
                    onPointerUp={handleResizePointerUp}
                    onPointerCancel={handleResizePointerUp}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      style={{
                        width: 'min(12px, 3cqmin)',
                        height: 'min(12px, 3cqmin)',
                      }}
                    >
                      <line x1="22" y1="12" x2="12" y2="22" />
                      <line x1="22" y1="18" x2="18" y2="22" />
                    </svg>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

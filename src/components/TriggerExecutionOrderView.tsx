import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Database,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ApexFile } from '../lib/apexTypes';
import {
  ORDERED_TRIGGER_CONTEXTS,
  SALESFORCE_ORDER_OF_EXECUTION,
  TRIGGER_RECURSION_SAMPLE_FILES,
  buildTriggerExecutionGraph,
  type DiagramEdge,
  type DiagramNode,
  type RecursiveChain,
  type TriggerContextKey,
} from '../lib/triggerOrderAnalyzer';

interface TriggerExecutionOrderViewProps {
  files: ApexFile[];
  onJumpToSource: (fileId: string, line: number) => void;
  onLoadRecursionSample: () => void;
}

type ContextFilter = 'all' | TriggerContextKey;
type OrderOperationTab = 'insert' | 'update' | 'delete';

const COLUMN_TITLES = [
  '01. Trigger Context',
  '02. Workspace Trigger',
  '03. Handler Chain',
  '04. DML & Re-Entry',
] as const;

const COL_X = [24, 286, 558, 830] as const;
const NODE_W = 216;
const NODE_H = 68;
const TOP_PAD = 60;
const ROW_GAP = 86;
const CANVAS_WIDTH = 1096;

function shortContextLabel(ctx: TriggerContextKey): string {
  return ctx.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function TriggerExecutionOrderView({
  files,
  onJumpToSource,
  onLoadRecursionSample,
}: TriggerExecutionOrderViewProps) {
  const graph = useMemo(() => buildTriggerExecutionGraph(files), [files]);

  const [selectedSObject, setSelectedSObject] = useState<string>('all');
  const [contextFilter, setContextFilter] = useState<ContextFilter>('all');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedChainId, setSelectedChainId] = useState<string | null>(null);
  const [orderOpTab, setOrderOpTab] = useState<OrderOperationTab>('update');
  const [zoom, setZoom] = useState<number>(1);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [simStepIndex, setSimStepIndex] = useState<number>(0);

  const hasSampleLoaded = useMemo(() => {
    const sampleNames = new Set(
      TRIGGER_RECURSION_SAMPLE_FILES.map((s) => s.name.toLowerCase())
    );
    return files.some((f) => sampleNames.has(f.name.toLowerCase()));
  }, [files]);

  // Filter nodes & edges based on selected SObject & ContextFilter
  const filteredGraph = useMemo(() => {
    const allowedTriggerIds = new Set(
      graph.triggers
        .filter((t) => selectedSObject === 'all' || t.sobject === selectedSObject)
        .filter(
          (t) =>
            contextFilter === 'all' || t.declaredContexts.includes(contextFilter)
        )
        .map((t) => `trig:${t.triggerName}`)
    );

    const visibleEdges = graph.edges.filter((edge) => {
      if (contextFilter !== 'all' && !edge.contexts.includes(contextFilter)) {
        return false;
      }
      if (selectedSObject === 'all') return true;
      return (
        allowedTriggerIds.has(edge.fromId) ||
        allowedTriggerIds.has(edge.toId) ||
        edge.kind === 'handler-to-handler' ||
        edge.kind === 'handler-to-dml'
      );
    });

    const connectedIds = new Set<string>();
    for (const id of allowedTriggerIds) connectedIds.add(id);

    // Iteratively include connected upstream contexts & downstream handlers/DML
    let changed = true;
    while (changed) {
      changed = false;
      for (const edge of visibleEdges) {
        const hasContextFilterMatch =
          contextFilter === 'all' || edge.contexts.includes(contextFilter);
        if (!hasContextFilterMatch) continue;

        if (connectedIds.has(edge.fromId) && !connectedIds.has(edge.toId)) {
          connectedIds.add(edge.toId);
          changed = true;
        }
        if (
          edge.kind === 'context-to-trigger' &&
          connectedIds.has(edge.toId) &&
          !connectedIds.has(edge.fromId)
        ) {
          connectedIds.add(edge.fromId);
          changed = true;
        }
      }
    }

    const visibleNodes = graph.nodes.filter((n) => connectedIds.has(n.id));
    const prunedEdges = visibleEdges.filter(
      (e) => connectedIds.has(e.fromId) && connectedIds.has(e.toId)
    );

    return {
      nodes: visibleNodes,
      edges: prunedEdges,
    };
  }, [graph, selectedSObject, contextFilter]);

  // Compute deterministic coordinates per column
  const positioned = useMemo(() => {
    const byCol: Record<0 | 1 | 2 | 3, DiagramNode[]> = {
      0: [],
      1: [],
      2: [],
      3: [],
    };
    for (const n of filteredGraph.nodes) {
      byCol[n.column].push(n);
    }
    ([0, 1, 2, 3] as const).forEach((c) => {
      byCol[c].sort((a, b) => a.orderIndex - b.orderIndex);
    });

    const maxRows = Math.max(
      1,
      byCol[0].length,
      byCol[1].length,
      byCol[2].length,
      byCol[3].length
    );

    const coords = new Map<string, { x: number; y: number }>();
    ([0, 1, 2, 3] as const).forEach((col) => {
      byCol[col].forEach((node, rowIdx) => {
        coords.set(node.id, {
          x: COL_X[col],
          y: TOP_PAD + rowIdx * ROW_GAP,
        });
      });
    });

    const nodesBottomY = TOP_PAD + (maxRows - 1) * ROW_GAP + NODE_H;
    const recursiveLoopCount = filteredGraph.edges.filter(
      (e) => e.kind === 'recursive-loop'
    ).length;
    const loopChannelSpace = Math.max(88, 56 + recursiveLoopCount * 36);
    const canvasHeight = Math.max(430, nodesBottomY + loopChannelSpace);
    return { coords, byCol, canvasHeight, nodesBottomY };
  }, [filteredGraph.nodes, filteredGraph.edges]);

  // Determine simulation sequence when user clicks "Simulate Execution"
  const simulationPath = useMemo(() => {
    const selectedChain = graph.recursiveChains.find((c) => c.id === selectedChainId);
    if (selectedChain) {
      const ctxNodeId = `ctx:${selectedChain.firedContext}`;
      const seq = filteredGraph.nodes.some((n) => n.id === ctxNodeId)
        ? [ctxNodeId, ...selectedChain.hopNodeIds]
        : [...selectedChain.hopNodeIds];
      return seq;
    }

    // Build path from visible nodes left-to-right
    const seq: string[] = [];
    for (const col of [0, 1, 2, 3] as const) {
      const first = positioned.byCol[col][0];
      if (first) seq.push(first.id);
    }
    if (graph.recursiveChains[0] && seq.length > 0) {
      const targetId = graph.recursiveChains[0].targetTriggerId;
      if (!seq.includes(targetId) || seq[seq.length - 1] !== targetId) {
        seq.push(targetId);
      }
    }
    return seq;
  }, [graph.recursiveChains, selectedChainId, filteredGraph.nodes, positioned.byCol]);

  useEffect(() => {
    if (!isSimulating || simulationPath.length === 0) return undefined;
    const timer = window.setInterval(() => {
      setSimStepIndex((prev) => {
        if (prev + 1 >= simulationPath.length) {
          setIsSimulating(false);
          return prev;
        }
        return prev + 1;
      });
    }, 680);
    return () => window.clearInterval(timer);
  }, [isSimulating, simulationPath.length]);

  const activeSimNodeId =
    isSimulating && simulationPath[simStepIndex] ? simulationPath[simStepIndex] : null;

  // Determine highlighted nodes & edges from selection or chain or simulation
  const highlightSet = useMemo(() => {
    const nodesSet = new Set<string>();
    const edgesSet = new Set<string>();

    if (selectedChainId) {
      const chain = graph.recursiveChains.find((c) => c.id === selectedChainId);
      if (chain) {
        chain.hopNodeIds.forEach((id) => nodesSet.add(id));
        chain.hopEdgeIds.forEach((id) => edgesSet.add(id));
        const ctxId = `ctx:${chain.firedContext}`;
        nodesSet.add(ctxId);
        filteredGraph.edges.forEach((e) => {
          if (e.fromId === ctxId && e.toId === chain.originTriggerId) {
            edgesSet.add(e.id);
          }
        });
      }
      return { nodes: nodesSet, edges: edgesSet, active: nodesSet.size > 0 };
    }

    const focusId = activeSimNodeId || selectedNodeId;
    if (!focusId) {
      return { nodes: nodesSet, edges: edgesSet, active: false };
    }

    nodesSet.add(focusId);
    // Downstream BFS
    const queue = [focusId];
    const visitedDown = new Set<string>([focusId]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const edge of filteredGraph.edges) {
        if (edge.fromId === cur) {
          edgesSet.add(edge.id);
          nodesSet.add(edge.toId);
          if (!visitedDown.has(edge.toId)) {
            visitedDown.add(edge.toId);
            queue.push(edge.toId);
          }
        }
      }
    }

    // Upstream BFS
    const upQueue = [focusId];
    const visitedUp = new Set<string>([focusId]);
    while (upQueue.length > 0) {
      const cur = upQueue.shift()!;
      for (const edge of filteredGraph.edges) {
        if (edge.toId === cur && !edge.isRecursive) {
          edgesSet.add(edge.id);
          nodesSet.add(edge.fromId);
          if (!visitedUp.has(edge.fromId)) {
            visitedUp.add(edge.fromId);
            upQueue.push(edge.fromId);
          }
        }
      }
    }

    return { nodes: nodesSet, edges: edgesSet, active: true };
  }, [selectedChainId, selectedNodeId, activeSimNodeId, graph.recursiveChains, filteredGraph.edges]);

  const selectedNode = useMemo(
    () =>
      filteredGraph.nodes.find((n) => n.id === (activeSimNodeId || selectedNodeId)) ||
      filteredGraph.nodes.find((n) => n.kind === 'trigger') ||
      filteredGraph.nodes[0] ||
      null,
    [filteredGraph.nodes, selectedNodeId, activeSimNodeId]
  );

  const selectedChain: RecursiveChain | null = useMemo(
    () => graph.recursiveChains.find((c) => c.id === selectedChainId) || null,
    [graph.recursiveChains, selectedChainId]
  );

  const activeOrderStages = useMemo(
    () => SALESFORCE_ORDER_OF_EXECUTION.filter((s) => s.appliesTo.includes(orderOpTab)),
    [orderOpTab]
  );

  const unguardedChainCount = graph.recursiveChains.filter(
    (c) => c.severity === 'unguarded'
  ).length;

  const handleToggleSimulation = () => {
    if (isSimulating) {
      setIsSimulating(false);
      return;
    }
    setSimStepIndex(0);
    setIsSimulating(true);
  };

  const loopEdgesOrdered = useMemo(
    () => filteredGraph.edges.filter((e) => e.kind === 'recursive-loop'),
    [filteredGraph.edges]
  );

  const renderEdgePath = (edge: DiagramEdge) => {
    const fromPos = positioned.coords.get(edge.fromId);
    const toPos = positioned.coords.get(edge.toId);
    if (!fromPos || !toPos) return null;

    const isFocused = !highlightSet.active || highlightSet.edges.has(edge.id);
    const isRecursive = edge.isRecursive;

    let pathD = '';
    let labelX = 0;
    let labelY = 0;

    if (edge.kind === 'recursive-loop') {
      // Route via open right margin -> bottom channel -> Col 1/2 gutter -> Trigger left-lower edge
      const loopIdx = Math.max(0, loopEdgesOrdered.findIndex((e) => e.id === edge.id));
      const sx = fromPos.x + NODE_W;
      const sy = fromPos.y + NODE_H * 0.5;
      const tx = toPos.x;
      const ty = toPos.y + NODE_H * 0.74;
      const rightRailX = COL_X[3] + NODE_W + 14 + loopIdx * 10;
      const leftGutterX = COL_X[1] - 14 - loopIdx * 8;
      const laneY = positioned.nodesBottomY + 34 + loopIdx * 30;
      const r = 12;
      pathD = [
        `M ${sx} ${sy}`,
        `L ${rightRailX - r} ${sy}`,
        `Q ${rightRailX} ${sy} ${rightRailX} ${sy + r}`,
        `L ${rightRailX} ${laneY - r}`,
        `Q ${rightRailX} ${laneY} ${rightRailX - r} ${laneY}`,
        `L ${leftGutterX + r} ${laneY}`,
        `Q ${leftGutterX} ${laneY} ${leftGutterX} ${laneY - r}`,
        `L ${leftGutterX} ${ty + r}`,
        `Q ${leftGutterX} ${ty} ${leftGutterX + r} ${ty}`,
        `L ${tx} ${ty}`,
      ].join(' ');
      labelX = (COL_X[1] + COL_X[3]) / 2;
      labelY = laneY;
    } else if (fromPos.x === toPos.x) {
      const sx = fromPos.x + NODE_W / 2;
      const sy = fromPos.y + NODE_H;
      const tx = toPos.x + NODE_W / 2;
      const ty = toPos.y;
      pathD = `M ${sx} ${sy} L ${tx} ${ty}`;
      labelX = sx + 14;
      labelY = (sy + ty) / 2;
    } else {
      const sx = fromPos.x + NODE_W;
      const sy = fromPos.y + NODE_H / 2;
      const tx = toPos.x;
      const ty = toPos.y + NODE_H / 2;
      const dx = (tx - sx) * 0.48;
      pathD = `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`;
      labelX = (sx + tx) / 2;
      labelY = (sy + ty) / 2 - 7;
    }

    const strokeColor = isRecursive
      ? edge.hasGuard
        ? '#d97706'
        : '#e11d48'
      : edge.kind === 'recursive-loop'
        ? '#0284c7'
        : highlightSet.active && highlightSet.edges.has(edge.id)
          ? '#0284c7'
          : '#64748b';

    const markerId = isRecursive
      ? edge.hasGuard
        ? 'url(#arrow-amber)'
        : 'url(#arrow-rose)'
      : highlightSet.active && highlightSet.edges.has(edge.id)
        ? 'url(#arrow-sky)'
        : 'url(#arrow-slate)';

    return (
      <g key={edge.id} opacity={isFocused ? 1 : 0.22}>
        <path
          d={pathD}
          fill="none"
          stroke={strokeColor}
          strokeWidth={isRecursive || (highlightSet.active && highlightSet.edges.has(edge.id)) ? 2.2 : 1.5}
          strokeDasharray={isRecursive ? '6 4' : undefined}
          markerEnd={markerId}
          className={isRecursive ? 'trigger-flow-dash transition-opacity duration-200' : 'transition-opacity duration-200'}
        />
        {(isRecursive || (highlightSet.active && highlightSet.edges.has(edge.id))) && (
          <g transform={`translate(${labelX}, ${labelY})`}>
            <rect
              x={-58}
              y={-10}
              width={116}
              height={18}
              rx={4}
              className={
                isRecursive
                  ? edge.hasGuard
                    ? 'fill-amber-50 dark:fill-amber-950/90 stroke-amber-400/70'
                    : 'fill-rose-50 dark:fill-rose-950/90 stroke-rose-400/70'
                  : 'fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700'
              }
              strokeWidth={1}
            />
            <text
              x={0}
              y={2}
              textAnchor="middle"
              className={`text-[10px] font-mono font-medium ${
                isRecursive
                  ? edge.hasGuard
                    ? 'fill-amber-700 dark:fill-amber-300'
                    : 'fill-rose-700 dark:fill-rose-300'
                  : 'fill-slate-700 dark:fill-slate-200'
              }`}
            >
              {edge.label.slice(0, 20)}
            </text>
          </g>
        )}
      </g>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-50 dark:bg-slate-950 min-h-0 overflow-hidden">
      {/* Header & Controls Bar */}
      <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight text-balance">
              Trigger Execution Order &amp; Recursion Map
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Trace Salesforce Save Order of Execution across workspace triggers, handler chains, and re-entrant DML cycles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onLoadRecursionSample}
              disabled={hasSampleLoaded}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                hasSampleLoaded
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                  : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {hasSampleLoaded ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Recursion Pack Loaded</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Load Recursion Sample</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleSimulation}
              disabled={simulationPath.length === 0}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                isSimulating
                  ? 'bg-amber-600 hover:bg-amber-700 text-white'
                  : 'bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-50'
              }`}
            >
              {isSimulating ? (
                <>
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>Stop Simulation</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Simulate Execution</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Summary Metrics & Filter Bar */}
        <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span className="text-slate-500 dark:text-slate-400">Triggers:</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {graph.triggers.length}
              </span>
            </div>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span className="text-slate-500 dark:text-slate-400">Contexts:</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {graph.activeContexts.length}
              </span>
            </div>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
            <div className="flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span className="text-slate-500 dark:text-slate-400">Handler Hops:</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {graph.nodes.filter((n) => n.kind === 'handler').length}
              </span>
            </div>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
            <div className="flex items-center gap-1.5">
              {unguardedChainCount > 0 ? (
                <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
              ) : graph.recursiveChains.length > 0 ? (
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              )}
              <span className="text-slate-500 dark:text-slate-400">Recursive Chains:</span>
              <span
                data-testid="recursive-chain-count"
                className={`font-mono font-semibold tabular-nums ${
                  unguardedChainCount > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : graph.recursiveChains.length > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {graph.recursiveChains.length}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="trigger-sobject-filter" className="sr-only">
              Filter by SObject
            </label>
            <select
              id="trigger-sobject-filter"
              value={selectedSObject}
              onChange={(e) => {
                setSelectedSObject(e.target.value);
                setSelectedNodeId(null);
                setSelectedChainId(null);
              }}
              className="px-2.5 py-1 text-xs font-mono bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="all">All SObjects ({graph.sobjects.length})</option>
              {graph.sobjects.map((obj) => (
                <option key={obj} value={obj}>
                  {obj}
                </option>
              ))}
            </select>

            {/* Trigger Context Segmented Filter */}
            <div
              role="group"
              aria-label="Filter by trigger context"
              className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
            >
              <button
                type="button"
                onClick={() => {
                  setContextFilter('all');
                  setSelectedChainId(null);
                }}
                aria-pressed={contextFilter === 'all'}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  contextFilter === 'all'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                All Contexts
              </button>
              {ORDERED_TRIGGER_CONTEXTS.map((ctx) => {
                const active = contextFilter === ctx;
                const present = graph.activeContexts.includes(ctx);
                return (
                  <button
                    key={ctx}
                    type="button"
                    disabled={!present}
                    onClick={() => {
                      setContextFilter(ctx);
                      setSelectedChainId(null);
                    }}
                    aria-pressed={active}
                    className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-sky-600 text-white'
                        : present
                          ? 'text-slate-700 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800'
                          : 'text-slate-400 dark:text-slate-600 opacity-55 cursor-not-allowed'
                    }`}
                  >
                    {shortContextLabel(ctx)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Diagram Canvas + Right Execution Inspector */}
      <div className="flex-1 flex flex-col lg:flex-row lg:min-h-0 overflow-y-auto lg:overflow-hidden">
        {/* Left: Interactive Diagram Canvas */}
        <div className="flex-1 flex flex-col min-w-0 min-h-[420px] bg-slate-50 dark:bg-slate-950 relative overflow-hidden">
          {/* Diagram Zoom Toolbar */}
          <div className="flex items-center justify-between px-4 py-2 bg-slate-100/70 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-xs shrink-0">
            <div className="flex items-center gap-3 text-slate-600 dark:text-slate-400">
              <span>Click any node or loop chain to trace its execution lineage</span>
              {(selectedNodeId || selectedChainId) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedNodeId(null);
                    setSelectedChainId(null);
                  }}
                  className="text-sky-700 dark:text-sky-400 font-medium hover:underline"
                >
                  Clear focus
                </button>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.1).toFixed(2))))}
                aria-label="Zoom out diagram"
                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
              >
                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 w-10 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
                aria-label="Zoom in diagram"
                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
              >
                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Reset diagram zoom"
                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          </div>

          {filteredGraph.nodes.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <GitBranch className="w-8 h-8 text-slate-400 mb-3" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No triggers match the active filters
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
                Create a `.trigger` file in the workspace or reset the SObject and context filters to visualize the execution pipeline.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedSObject('all');
                  setContextFilter('all');
                }}
                className="mt-4 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="flex-1 overflow-auto p-4">
              <div
                data-testid="trigger-order-canvas"
                style={{
                  width: CANVAS_WIDTH * zoom,
                  height: positioned.canvasHeight * zoom,
                }}
                className="relative mx-auto"
              >
                <div
                  style={{
                    width: CANVAS_WIDTH,
                    height: positioned.canvasHeight,
                    transform: `scale(${zoom})`,
                    transformOrigin: 'top left',
                  }}
                  className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/55"
                >
                  {/* Column Header Labels */}
                  {COLUMN_TITLES.map((title, colIdx) => (
                    <div
                      key={title}
                      style={{ left: COL_X[colIdx], width: NODE_W }}
                      className="absolute top-3 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800 pb-1.5"
                    >
                      <span>{title}</span>
                      <span className="font-mono tabular-nums text-[10px]">
                        {positioned.byCol[colIdx as 0 | 1 | 2 | 3].length}
                      </span>
                    </div>
                  ))}

                  {/* SVG Connectors & Recursive Return Arcs */}
                  <svg
                    width={CANVAS_WIDTH}
                    height={positioned.canvasHeight}
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none"
                  >
                    <defs>
                      <marker
                        id="arrow-slate"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 8 5 L 0 9 z" fill="#64748b" />
                      </marker>
                      <marker
                        id="arrow-sky"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 8 5 L 0 9 z" fill="#0284c7" />
                      </marker>
                      <marker
                        id="arrow-amber"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 8 5 L 0 9 z" fill="#d97706" />
                      </marker>
                      <marker
                        id="arrow-rose"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 8 5 L 0 9 z" fill="#e11d48" />
                      </marker>
                    </defs>

                    {/* Subtle column lane separators */}
                    {[1, 2, 3].map((colIdx) => (
                      <line
                        key={colIdx}
                        x1={COL_X[colIdx] - 24}
                        y1={44}
                        x2={COL_X[colIdx] - 24}
                        y2={positioned.canvasHeight - 16}
                        stroke="currentColor"
                        className="text-slate-200/70 dark:text-slate-800/70"
                        strokeDasharray="3 4"
                      />
                    ))}

                    {filteredGraph.edges.map((edge) => renderEdgePath(edge))}
                  </svg>

                  {/* Interactive Accessible Nodes */}
                  {filteredGraph.nodes.map((node) => {
                    const pos = positioned.coords.get(node.id);
                    if (!pos) return null;

                    const isSelected =
                      selectedNodeId === node.id || activeSimNodeId === node.id;
                    const isHighlighted =
                      !highlightSet.active || highlightSet.nodes.has(node.id);

                    const kindBorder =
                      node.kind === 'context'
                        ? node.context?.startsWith('before')
                          ? 'border-sky-300 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/35'
                          : 'border-indigo-300 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/35'
                        : node.kind === 'trigger'
                          ? node.isRecursiveTarget
                            ? 'border-rose-400 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/35'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                          : node.kind === 'dml'
                            ? 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900';

                    return (
                      <button
                        key={node.id}
                        type="button"
                        data-node-id={node.id}
                        data-node-selected={isSelected ? 'true' : 'false'}
                        onClick={() => {
                          setSelectedChainId(null);
                          setSelectedNodeId((prev) =>
                            prev === node.id ? null : node.id
                          );
                        }}
                        style={{
                          left: pos.x,
                          top: pos.y,
                          width: NODE_W,
                          height: NODE_H,
                        }}
                        aria-label={`${node.kind} ${node.label} ${node.sublabel}`}
                        className={`absolute px-3 py-2 rounded-lg border text-left transition-[transform,opacity,box-shadow,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${kindBorder} ${
                          isSelected
                            ? 'ring-2 ring-sky-500 shadow-md scale-[1.02] z-10'
                            : 'hover:border-sky-400 dark:hover:border-sky-600'
                        } ${isHighlighted ? 'opacity-100' : 'opacity-30'}`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {node.label}
                          </span>
                          {node.isRecursiveTarget && (
                            <AlertTriangle
                              className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0"
                              aria-label="Recursive re-entry target"
                            />
                          )}
                          {node.hasRecursionGuard && node.kind !== 'context' && !node.isRecursiveTarget && (
                            <ShieldCheck
                              className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                              aria-label="Recursion guard detected"
                            />
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate mt-1">
                          {node.sublabel}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Execution Inspector & Save Order of Execution Rail */}
        <aside
          aria-label="Trigger execution inspector"
          className="w-full lg:w-[376px] border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 overflow-y-auto shrink-0 divide-y divide-slate-200 dark:divide-slate-800"
        >
          {/* Selected Node or Chain Inspector */}
          <div className="p-4">
            <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              {selectedChain ? 'Selected Recursive Chain' : 'Node Inspector'}
            </h2>

            {selectedChain ? (
              <div className="mt-2.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {selectedChain.originTriggerName} → {selectedChain.targetTriggerName}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      {selectedChain.kind === 'self-recursion'
                        ? 'Direct Same-Object Re-Entry'
                        : 'Cross-Object Trigger Cascade Loop'}{' '}
                      · {selectedChain.dmlOperation} {selectedChain.targetSObject}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-700 dark:text-slate-300 font-mono space-y-1 bg-slate-50 dark:bg-slate-950 p-2.5 rounded-md border border-slate-200 dark:border-slate-800">
                  {selectedChain.stepLabels.map((lbl, idx) => (
                    <div key={`${lbl}-${idx}`} className="flex items-center gap-1.5">
                      <span className="text-slate-400 tabular-nums">{idx + 1}.</span>
                      <span className="truncate">{lbl}</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span
                    className={`text-[11px] font-medium ${
                      selectedChain.hasRecursionGuard
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {selectedChain.hasRecursionGuard
                      ? `Guarded (${selectedChain.guardEvidence})`
                      : 'Unguarded: add static Set<Id> guard'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToSource(selectedChain.sourceFileId, selectedChain.sourceLine)
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline shrink-0"
                  >
                    <span>Jump to Source</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : selectedNode ? (
              <div className="mt-2.5 space-y-2">
                <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 break-all">
                  {selectedNode.label}
                </div>
                <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
                  {selectedNode.sublabel}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {selectedNode.kind === 'context' &&
                    `Fires during Salesforce ${
                      selectedNode.context?.startsWith('before')
                        ? 'Before-Save (Stage 3)'
                        : 'After-Save (Stage 7)'
                    } phase.`}
                  {selectedNode.kind === 'trigger' &&
                    `Workspace trigger on ${selectedNode.sobject}. ${
                      selectedNode.hasRecursionGuard
                        ? `Static guard detected (${selectedNode.guardEvidence}).`
                        : 'No static re-entrancy Set<Id> guard in trigger body.'
                    }`}
                  {selectedNode.kind === 'handler' &&
                    `Handler method executes ${selectedNode.soqlCount ?? 0} SOQL query block(s). ${
                      selectedNode.hasRecursionGuard
                        ? `Protected by ${selectedNode.guardEvidence}.`
                        : 'No static recursion guard detected in method scope.'
                    }`}
                  {selectedNode.kind === 'dml' &&
                    `Performs ${selectedNode.dmlOp} on ${selectedNode.sobject}, triggering re-entry if an active ${selectedNode.sobject} trigger listens to this DML context.`}
                </div>
                {selectedNode.fileId && selectedNode.line && (
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToSource(selectedNode.fileId!, selectedNode.line!)
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline"
                  >
                    <span>Jump to Source (Line {selectedNode.line})</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ) : null}
          </div>

          {/* Recursive Execution Chains Panel */}
          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Recursive Execution Chains
              </h2>
              <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                {graph.recursiveChains.length}
              </span>
            </div>

            {graph.recursiveChains.length === 0 ? (
              <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                No DML recursion loops detected in the current workspace triggers. Load the sample pack or add DML inside a trigger handler to inspect cycle paths.
              </p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {graph.recursiveChains.map((chain) => {
                  const active = selectedChainId === chain.id;
                  return (
                    <button
                      key={chain.id}
                      type="button"
                      onClick={() => {
                        setSelectedNodeId(null);
                        setSelectedChainId((prev) =>
                          prev === chain.id ? null : chain.id
                        );
                      }}
                      className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                        active
                          ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {chain.originSObject} → {chain.targetSObject}
                        </span>
                        <span
                          className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                            chain.severity === 'unguarded'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {chain.severity === 'unguarded' ? 'Unguarded Risk' : 'Guarded'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate mt-1">
                        {chain.dmlOperation} {chain.targetSObject} · fires {chain.firedContext}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Salesforce Canonical Save Order of Execution */}
          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Salesforce Save Order
              </h2>
              <div
                role="group"
                aria-label="Save order DML event"
                className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800"
              >
                {(['insert', 'update', 'delete'] as OrderOperationTab[]).map((op) => (
                  <button
                    key={op}
                    type="button"
                    onClick={() => setOrderOpTab(op)}
                    aria-pressed={orderOpTab === op}
                    className={`px-2 py-0.5 text-[11px] font-medium capitalize rounded transition-colors ${
                      orderOpTab === op
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {op}
                  </button>
                ))}
              </div>
            </div>

            <ol className="mt-3 space-y-2">
              {activeOrderStages.map((stage) => {
                const isWorkspaceStage = Boolean(stage.workspaceHook);
                return (
                  <li
                    key={stage.step}
                    className={`flex items-start gap-2.5 text-xs ${
                      isWorkspaceStage
                        ? 'text-slate-900 dark:text-slate-100 font-medium'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span
                      className={`font-mono tabular-nums text-[11px] w-5 shrink-0 pt-0.5 ${
                        stage.workspaceHook === 'before'
                          ? 'text-sky-600 dark:text-sky-400 font-semibold'
                          : stage.workspaceHook === 'after'
                            ? 'text-indigo-600 dark:text-indigo-400 font-semibold'
                            : stage.workspaceHook === 'recursion'
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {String(stage.step).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <div>{stage.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                        {stage.description}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}

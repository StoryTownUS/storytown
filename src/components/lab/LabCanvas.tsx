'use client';

/* ═══════════════════════════════════════════════════════════════
   LAB CANVAS — React Flow canvas for node-based pipelines
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useCallback, useRef, useMemo, useEffect, useImperativeHandle, forwardRef } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type Edge,
  type Node,
  type OnConnect,
  BackgroundVariant,
  Panel,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { LabModelNode, type LabModelNodeData } from './LabModelNode';
import { LabInputNode, type LabInputNodeData } from './LabInputNode';
import { LabOutputNode, type LabOutputNodeData } from './LabOutputNode';
import { LAB_MODELS, MODEL_CATEGORIES, type LabModel, type ModelCategory } from '@/lib/lab/labModels';
import {
  type Workflow, type WorkflowNode, type NodeStatus,
  importFalWorkflow, executeWorkflow,
  type ExecuteNodeFn,
} from '@/lib/lab/workflowEngine';
import { getProviderConfig } from '@/lib/providerStore';
import { supabase } from '@/lib/supabase';

import { StSelect } from '@/components/ui/select';
// Helper: get auth headers for Lab API calls
async function labAuthHeaders(): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;
  return headers;
}

// Endpoints that support Google Direct routing
const GOOGLE_DIRECT_ENDPOINTS = new Set([
  'fal-ai/veo3.1/image-to-video',
  'fal-ai/veo3.1/fast/image-to-video',
  'fal-ai/veo3/image-to-video',
  'fal-ai/veo3/fast/image-to-video',
]);

export type KeyRoute = 'fal' | 'google';

// ── Node Types ──

const nodeTypes = {
  labModel: LabModelNode,
  labInput: LabInputNode,
  labOutput: LabOutputNode,
};

// ── Edge Style ──

const defaultEdgeOptions = {
  style: { stroke: '#7c3aed', strokeWidth: 2 },
  animated: true,
};

// ── Helpers ──

let nodeIdCounter = 0;
function nextId() { return `node-${++nodeIdCounter}-${Date.now()}`; }

// ── Snapshot type for AI awareness ──

export interface CanvasSnapshot {
  nodes: {
    id: string;
    type: string;
    modelId?: string;
    modelName?: string;
    status?: string;
    values?: Record<string, any>;
    result?: any;
    error?: string;
  }[];
  edges: {
    source: string;
    target: string;
    sourceHandle?: string;
    targetHandle?: string;
  }[];
  workflowTitle: string;
}

// ── Imperative ref for AI commands ──

export interface LabCanvasRef {
  addModelById: (modelId: string, nodeId: string, position?: { x: number; y: number }) => void;
  addInputNode: () => void;
  addOutputNode: () => void;
  connectNodes: (source: string, target: string, sourceHandle?: string, targetHandle?: string) => void;
  setNodeParam: (nodeId: string, key: string, value: any) => void;
  replaceNode: (oldNodeId: string, newModelId: string) => void;
  clearCanvas: () => void;
  executeWorkflow: () => void;
}

// ══════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ══════════════════════════════════════════════════════════════

interface LabCanvasProps {
  onStatusUpdate?: (msg: string) => void;
  onCanvasSnapshot?: (snapshot: CanvasSnapshot) => void;
}

const LabCanvasInner = forwardRef<LabCanvasRef, LabCanvasProps>(function LabCanvas({ onStatusUpdate, onCanvasSnapshot }, ref) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Palette state
  const [showPalette, setShowPalette] = useState(true);
  const [paletteCategory, setPaletteCategory] = useState<ModelCategory | 'all'>('all');
  const [paletteSearch, setPaletteSearch] = useState('');

  // Workflow state
  const [running, setRunning] = useState(false);
  const [workflowTitle, setWorkflowTitle] = useState('Untitled Workflow');
  const abortRef = useRef<AbortController | null>(null);

  // Key routing
  const [keyRoute, setKeyRoute] = useState<KeyRoute>('fal');

  // Node values (all editable params keyed by nodeId)
  const nodeValuesRef = useRef<Map<string, Record<string, any>>>(new Map());

  // ── Value Change Handler ──
  const handleValueChange = useCallback((nodeId: string, key: string, value: any) => {
    const current = nodeValuesRef.current.get(nodeId) || {};
    current[key] = value;
    nodeValuesRef.current.set(nodeId, current);

    setNodes(nds => nds.map(n => {
      if (n.id !== nodeId) return n;
      return {
        ...n,
        data: {
          ...n.data,
          values: { ...current },
        },
      };
    }));
  }, [setNodes]);

  // ── Connection Handler ──
  const onConnect: OnConnect = useCallback((params: Connection) => {
    setEdges(eds => addEdge({
      ...params,
      style: { stroke: '#7c3aed', strokeWidth: 2 },
      animated: true,
    }, eds));

    // When a connection is made, update the target node's input
    // to reference the source node's output: $sourceId.sourceHandle
    if (params.source && params.target && params.sourceHandle && params.targetHandle) {
      const ref = `$${params.source}.${params.sourceHandle}`;
      handleValueChange(params.target, params.targetHandle, ref);
    }
  }, [setEdges, handleValueChange]);

  // ── Add Model Node (from palette click) ──
  const addModelNode = useCallback((model: LabModel) => {
    const id = nextId();
    const defaultValues: Record<string, any> = {};
    model.inputs.forEach(port => {
      if (port.defaultValue !== undefined) {
        defaultValues[port.name] = port.defaultValue;
      }
    });
    nodeValuesRef.current.set(id, defaultValues);

    const newNode: Node = {
      id,
      type: 'labModel',
      position: { x: 300 + Math.random() * 200, y: 100 + Math.random() * 200 },
      data: {
        model,
        values: defaultValues,
        status: 'idle' as NodeStatus,
        onValueChange: handleValueChange,
      } satisfies LabModelNodeData,
    };
    setNodes(nds => [...nds, newNode]);
  }, [setNodes, handleValueChange]);

  // ── Add Model by ID (from AI commands) ──
  const addModelById = useCallback((modelId: string, nodeId: string, position?: { x: number; y: number }) => {
    const model = LAB_MODELS.find(m => m.id === modelId);
    if (!model) {
      onStatusUpdate?.(`Unknown model: ${modelId}`);
      return;
    }
    const defaultValues: Record<string, any> = {};
    model.inputs.forEach(port => {
      if (port.defaultValue !== undefined) {
        defaultValues[port.name] = port.defaultValue;
      }
    });
    nodeValuesRef.current.set(nodeId, defaultValues);

    const newNode: Node = {
      id: nodeId,
      type: 'labModel',
      position: position || { x: 300 + Math.random() * 200, y: 100 + Math.random() * 200 },
      data: {
        model,
        values: defaultValues,
        status: 'idle' as NodeStatus,
        onValueChange: handleValueChange,
      } satisfies LabModelNodeData,
    };
    setNodes(nds => [...nds, newNode]);
  }, [setNodes, handleValueChange, onStatusUpdate]);

  // ── Add Input Node ──
  const addInputNode = useCallback(() => {
    const id = 'input';
    if (nodes.find(n => n.id === 'input')) return;

    nodeValuesRef.current.set(id, {});
    const newNode: Node = {
      id,
      type: 'labInput',
      position: { x: 50, y: 200 },
      data: {
        schema: { input: {
          prompt: { name: 'prompt', label: 'Prompt', type: 'string', required: true },
        }, output: {} },
        values: {},
        onValueChange: handleValueChange,
      } satisfies LabInputNodeData,
    };
    setNodes(nds => [...nds, newNode]);
  }, [setNodes, nodes, handleValueChange]);

  // ── Add Output Node ──
  const addOutputNode = useCallback(() => {
    const id = 'output';
    if (nodes.find(n => n.id === 'output')) return;

    const newNode: Node = {
      id,
      type: 'labOutput',
      position: { x: 800, y: 200 },
      data: {
        status: 'idle',
      } satisfies LabOutputNodeData,
    };
    setNodes(nds => [...nds, newNode]);
  }, [setNodes, nodes]);

  // ── Replace Node (swap model, keep position + connections) ──
  const replaceNode = useCallback((oldNodeId: string, newModelId: string) => {
    const model = LAB_MODELS.find(m => m.id === newModelId);
    if (!model) {
      onStatusUpdate?.(`Unknown model: ${newModelId}`);
      return;
    }
    const defaultValues: Record<string, any> = {};
    model.inputs.forEach(port => {
      if (port.defaultValue !== undefined) {
        defaultValues[port.name] = port.defaultValue;
      }
    });
    nodeValuesRef.current.set(oldNodeId, defaultValues);

    setNodes(nds => nds.map(n => {
      if (n.id !== oldNodeId) return n;
      return {
        ...n,
        data: {
          model,
          values: defaultValues,
          status: 'idle' as NodeStatus,
          onValueChange: handleValueChange,
        } satisfies LabModelNodeData,
      };
    }));
    onStatusUpdate?.(`Replaced ${oldNodeId} → ${model.name}`);
  }, [setNodes, handleValueChange, onStatusUpdate]);

  // ── Connect Nodes (from AI commands) ──
  const connectNodes = useCallback((source: string, target: string, sourceHandle?: string, targetHandle?: string) => {
    const newEdge: Edge = {
      id: `${source}-${target}-${sourceHandle || 'out'}-${targetHandle || 'in'}`,
      source,
      target,
      sourceHandle: sourceHandle || null,
      targetHandle: targetHandle || null,
      style: { stroke: '#7c3aed', strokeWidth: 2 },
      animated: true,
    } as Edge;
    setEdges(eds => addEdge(newEdge, eds));

    // Wire input reference
    if (sourceHandle && targetHandle) {
      const ref = `$${source}.${sourceHandle}`;
      handleValueChange(target, targetHandle, ref);
    }
  }, [setEdges, handleValueChange]);

  // ── Execute Workflow ──
  const executeCurrentWorkflow = useCallback(async () => {
    if (running) return;
    setRunning(true);
    onStatusUpdate?.('Starting workflow...');
    abortRef.current = new AbortController();

    try {
      // Build workflow from current canvas
      const workflowNodes: Record<string, WorkflowNode> = {};

      for (const node of nodes) {
        const deps = edges
          .filter(e => e.target === node.id)
          .map(e => e.source);

        workflowNodes[node.id] = {
          id: node.id,
          type: node.type === 'labInput' ? 'input' : node.type === 'labOutput' ? 'display' : 'run',
          app: (node.data as unknown as LabModelNodeData)?.model?.id,
          depends: deps,
          input: nodeValuesRef.current.get(node.id) || {},
          fields: (node.data as unknown as LabOutputNodeData)?.fields,
          metadata: { position: node.position },
          status: 'idle',
        };
      }

      const workflow: Workflow = {
        name: workflowTitle,
        nodes: workflowNodes,
        output: {},
      };

      // Collect input values
      const inputValues = nodeValuesRef.current.get('input') || {};

      // Status change handler — update node visuals in real time
      const onStatus = (nodeId: string, status: NodeStatus, result?: any, error?: string) => {
        onStatusUpdate?.(
          status === 'running' ? `Running ${nodeId}...` :
          status === 'done' ? `[done] ${nodeId}` :
          status === 'error' ? `[error] ${nodeId} failed` :
          `${nodeId}: ${status}`
        );

        setNodes(nds => nds.map(n => {
          if (n.id !== nodeId) return n;
          return {
            ...n,
            data: { ...n.data, status, result, error },
          };
        }));
      };

      // Executor -- calls the API
      const executor: ExecuteNodeFn = async (node, resolvedInput) => {
        if (!node.app) throw new Error(`Node ${node.id} has no model`);

        const config = getProviderConfig();
        const model = LAB_MODELS.find(m => m.id === node.app);
        const isQueue = model?.execMode === 'queue';

        // Route through Google Direct if selected AND the endpoint supports it
        const useGoogleDirect = keyRoute === 'google' && GOOGLE_DIRECT_ENDPOINTS.has(node.app!);

        if (useGoogleDirect) {
          // Google Direct -- calls Veo via user's own Google API key
          const authHeaders = await labAuthHeaders();
          const res = await fetch('/api/lab/google', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              endpoint: node.app,
              params: resolvedInput,
              googleKey: config.googleKey,
            }),
          });

          const data = await res.json();
          if (!res.ok) throw new Error(data.error || `Google API error ${res.status}`);
          return data.data;
        }

        // Default: fal.ai routing
        const authHeaders = await labAuthHeaders();
        const res = await fetch('/api/lab', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            endpoint: node.app,
            params: resolvedInput,
            falKey: config.falKey,
            queue: isQueue,
          }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `API error ${res.status}`);

        // If queue mode, poll for result
        if (isQueue && data.requestId) {
          return await pollForResult(data.requestId, config.falKey, abortRef.current!.signal);
        }

        return data.data;
      };

      await executeWorkflow(workflow, inputValues, executor, onStatus, {
        parallel: true,
        signal: abortRef.current.signal,
      });

      onStatusUpdate?.('Workflow complete');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== 'Workflow cancelled') {
        onStatusUpdate?.(`Error: ${msg}`);
      }
    }
    setRunning(false);
  }, [running, nodes, edges, workflowTitle, onStatusUpdate, setNodes]);

  // ── Cancel ──
  const cancelWorkflow = useCallback(() => {
    abortRef.current?.abort();
    setRunning(false);
    onStatusUpdate?.('Workflow cancelled');
  }, [onStatusUpdate]);

  // ── Import Workflow from JSON ──
  const importWorkflow = useCallback((json: any) => {
    try {
      const wf = importFalWorkflow(json);
      setWorkflowTitle(wf.title || wf.name);

      const newNodes: Node[] = [];
      const newEdges: Edge[] = [];
      nodeValuesRef.current.clear();

      for (const [id, wfNode] of Object.entries(wf.nodes)) {
        nodeValuesRef.current.set(id, { ...wfNode.input });

        if (wfNode.type === 'input') {
          newNodes.push({
            id,
            type: 'labInput',
            position: wfNode.metadata.position,
            data: {
              schema: wf.schema,
              values: wfNode.input,
              onValueChange: handleValueChange,
            } satisfies LabInputNodeData,
          });
        } else if (wfNode.type === 'display') {
          newNodes.push({
            id,
            type: 'labOutput',
            position: wfNode.metadata.position,
            data: {
              fields: wfNode.fields,
              status: 'idle',
            } satisfies LabOutputNodeData,
          });
        } else {
          // Find matching model in registry
          const model = LAB_MODELS.find(m => m.id === wfNode.app);
          newNodes.push({
            id,
            type: 'labModel',
            position: wfNode.metadata.position,
            data: {
              model: model || {
                // Fallback for unknown models
                id: wfNode.app || 'unknown',
                name: wfNode.metadata.label || wfNode.app?.split('/').pop() || id,
                category: 'utility' as ModelCategory,
                costTier: '$$' as const,
                execMode: 'sync' as const,
                description: 'Unknown model',
                icon: '',
                inputs: [],
                outputs: [{ name: 'output', label: 'Output', type: 'object' as const }],
              },
              values: wfNode.input,
              status: 'idle' as NodeStatus,
              onValueChange: handleValueChange,
            } satisfies LabModelNodeData,
          });
        }

        // Create edges from depends
        for (const dep of wfNode.depends) {
          newEdges.push({
            id: `${dep}-${id}`,
            source: dep,
            target: id,
            style: { stroke: '#7c3aed', strokeWidth: 2 },
            animated: true,
          });
        }
      }

      setNodes(newNodes);
      setEdges(newEdges);
      onStatusUpdate?.(`Imported "${wf.title || wf.name}" (${newNodes.length} nodes)`);
    } catch (err) {
      onStatusUpdate?.(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [setNodes, setEdges, handleValueChange, onStatusUpdate]);

  // ── File Import ──
  const handleFileImport = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        importWorkflow(json);
      } catch {
        onStatusUpdate?.('Failed to parse workflow JSON');
      }
    };
    input.click();
  }, [importWorkflow, onStatusUpdate]);

  // ── Clear Canvas ──
  const clearCanvas = useCallback(() => {
    setNodes([]);
    setEdges([]);
    nodeValuesRef.current.clear();
    nodeIdCounter = 0;
  }, [setNodes, setEdges]);

  // ── Canvas Snapshot (debounced) ──
  const snapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!onCanvasSnapshot) return;
    if (snapshotTimerRef.current) clearTimeout(snapshotTimerRef.current);
    snapshotTimerRef.current = setTimeout(() => {
      const snapshot: CanvasSnapshot = {
        nodes: nodes.map(n => ({
          id: n.id,
          type: n.type || 'unknown',
          modelId: (n.data as any)?.model?.id,
          modelName: (n.data as any)?.model?.name,
          status: (n.data as any)?.status,
          values: (n.data as any)?.values,
          result: (n.data as any)?.result,
          error: (n.data as any)?.error,
        })),
        edges: edges.map(e => ({
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle || undefined,
          targetHandle: e.targetHandle || undefined,
        })),
        workflowTitle,
      };
      onCanvasSnapshot(snapshot);
    }, 500);
    return () => { if (snapshotTimerRef.current) clearTimeout(snapshotTimerRef.current); };
  }, [nodes, edges, workflowTitle, onCanvasSnapshot]);

  // ── Imperative Handle (for AI commands) ──
  useImperativeHandle(ref, () => ({
    addModelById,
    addInputNode,
    addOutputNode,
    connectNodes,
    setNodeParam: handleValueChange,
    replaceNode,
    clearCanvas,
    executeWorkflow: executeCurrentWorkflow,
  }), [addModelById, addInputNode, addOutputNode, connectNodes, handleValueChange, replaceNode, clearCanvas, executeCurrentWorkflow]);

  // ── Palette Filter ──
  const filteredModels = useMemo(() => {
    let models = LAB_MODELS;
    if (paletteCategory !== 'all') {
      models = models.filter(m => m.category === paletteCategory);
    }
    if (paletteSearch) {
      const q = paletteSearch.toLowerCase();
      models = models.filter(m =>
        m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q)
      );
    }
    return models;
  }, [paletteCategory, paletteSearch]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        nodeTypes={nodeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        fitView
        proOptions={{ hideAttribution: true }}
        style={{ background: '#0a0e1a' }}
        deleteKeyCode={['Backspace', 'Delete']}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1e293b" />
        <Controls
          style={{ background: '#111827', border: '1px solid #1e293b', borderRadius: '8px' }}
        />
        <MiniMap
          nodeColor={n => {
            if (n.type === 'labInput') return '#3b82f6';
            if (n.type === 'labOutput') return '#10b981';
            return '#7c3aed';
          }}
          style={{ background: '#111827', border: '1px solid #1e293b', borderRadius: '8px' }}
          maskColor="rgba(10,14,26,0.8)"
        />

        {/* ── Top Toolbar ── */}
        <Panel position="top-center">
          <div style={{
            display: 'flex', alignItems: 'center', gap: '8px',
            background: '#111827ee', borderRadius: '10px', padding: '6px 12px',
            border: '1px solid #1e293b', backdropFilter: 'blur(12px)',
          }}>
            <input
              type="text"
              value={workflowTitle}
              onChange={e => setWorkflowTitle(e.target.value)}
              style={{
                background: 'transparent', border: 'none', color: '#e2e8f0',
                fontSize: '13px', fontWeight: 700, width: '180px', textAlign: 'center',
              }}
            />
            <div style={{ width: '1px', height: '20px', background: '#334155' }} />

            <button onClick={addInputNode} title="Add Input" style={btnStyle}>Input</button>
            <button onClick={addOutputNode} title="Add Output" style={btnStyle}>Output</button>
            <button onClick={() => setShowPalette(!showPalette)} style={btnStyle}>
              {showPalette ? 'Hide' : 'Models'}
            </button>

            <div style={{ width: '1px', height: '20px', background: '#334155' }} />

            {/* Key Route Selector */}
            <StSelect
              value={keyRoute}
              onChange={e => setKeyRoute(e.target.value as KeyRoute)}
              title={keyRoute === 'google' ? 'Veo models use your Google API key (free)' : 'All models route through fal.ai'}
            >
              <option value="fal">fal.ai</option>
              <option value="google">Google Direct</option>
            </StSelect>

            <div style={{ width: '1px', height: '20px', background: '#334155' }} />

            {!running ? (
              <button onClick={executeCurrentWorkflow} style={{
                ...btnStyle,
                background: 'linear-gradient(135deg, #7c3aed, #3b82f6)',
                color: 'white',
                fontWeight: 700,
              }}>Run</button>
            ) : (
              <button onClick={cancelWorkflow} style={{
                ...btnStyle,
                background: '#ef444430',
                color: '#ef4444',
                fontWeight: 700,
              }}>Stop</button>
            )}

            <div style={{ width: '1px', height: '20px', background: '#334155' }} />
            <button onClick={handleFileImport} title="Import workflow JSON" style={btnStyle}>Import</button>
            <button onClick={clearCanvas} title="Clear canvas" style={btnStyle}>Clear</button>
          </div>
        </Panel>
      </ReactFlow>

      {/* ── Model Palette (Right Side) ── */}
      {showPalette && (
        <div style={{
          position: 'absolute', top: 0, right: 0, bottom: 0,
          width: '260px', background: '#0d1117', borderLeft: '1px solid #1e293b',
          display: 'flex', flexDirection: 'column', zIndex: 10,
          overflow: 'hidden',
        }}>
          {/* Palette Header */}
          <div style={{
            padding: '12px', borderBottom: '1px solid #1e293b',
          }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#e2e8f0', marginBottom: '8px' }}>
              Models
            </div>
            <input
              type="text"
              placeholder="Search models..."
              value={paletteSearch}
              onChange={e => setPaletteSearch(e.target.value)}
              style={{
                width: '100%', padding: '6px 10px', background: '#111827',
                border: '1px solid #1e293b', borderRadius: '6px', color: '#e2e8f0',
                fontSize: '11px',
              }}
            />
          </div>

          {/* Category Tabs */}
          <div style={{
            padding: '6px 12px', display: 'flex', flexWrap: 'wrap', gap: '4px',
            borderBottom: '1px solid #1e293b',
          }}>
            <button
              onClick={() => setPaletteCategory('all')}
              style={catBtnStyle(paletteCategory === 'all')}
            >All</button>
            {MODEL_CATEGORIES.map(cat => (
              <button
                key={cat.key}
                onClick={() => setPaletteCategory(cat.key)}
                style={catBtnStyle(paletteCategory === cat.key)}
              >{cat.icon} {cat.label}</button>
            ))}
          </div>

          {/* Model List */}
          <div style={{ flex: 1, overflow: 'auto', padding: '8px' }}>
            {filteredModels.map(model => (
              <button
                key={model.id}
                onClick={() => addModelNode(model)}
                style={{
                  display: 'flex', alignItems: 'flex-start', gap: '8px',
                  width: '100%', padding: '8px 10px', marginBottom: '4px',
                  background: '#111827', border: '1px solid #1e293b',
                  borderRadius: '8px', cursor: 'pointer', textAlign: 'left',
                  transition: 'all 0.15s',
                }}
                onMouseEnter={e => {
                  (e.target as HTMLElement).style.borderColor = '#7c3aed50';
                  (e.target as HTMLElement).style.background = '#7c3aed10';
                }}
                onMouseLeave={e => {
                  (e.target as HTMLElement).style.borderColor = '#1e293b';
                  (e.target as HTMLElement).style.background = '#111827';
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{
                    fontSize: '11px', fontWeight: 700, color: '#e2e8f0',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>{model.name}</div>
                  <div style={{ fontSize: '9px', color: '#64748b', lineHeight: 1.3, marginTop: '2px' }}>
                    {model.description.slice(0, 60)}{model.description.length > 60 ? '...' : ''}
                  </div>
                  <div style={{ display: 'flex', gap: '4px', marginTop: '3px' }}>
                    <span style={{
                      fontSize: '8px', fontWeight: 700, padding: '1px 5px',
                      background: model.costTier === '$' ? '#10b98115' : model.costTier === '$$' ? '#f59e0b15' : '#ef444415',
                      color: model.costTier === '$' ? '#10b981' : model.costTier === '$$' ? '#f59e0b' : '#ef4444',
                      borderRadius: '3px',
                    }}>{model.costTier}</span>
                    <span style={{
                      fontSize: '8px', fontWeight: 600, padding: '1px 5px',
                      background: '#47556920', color: '#94a3b8', borderRadius: '3px',
                    }}>{model.execMode}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});

export default LabCanvasInner;

// ── Queue Polling ──

async function pollForResult(
  requestId: string,
  falKey: string | undefined,
  signal: AbortSignal,
  maxAttempts = 120,
): Promise<any> {
  for (let i = 0; i < maxAttempts; i++) {
    if (signal.aborted) throw new Error('Workflow cancelled');
    await new Promise(r => setTimeout(r, 3000)); // Poll every 3s

    const authH = await labAuthHeaders();
    const res = await fetch('/api/lab/status', {
      method: 'POST',
      headers: authH,
      body: JSON.stringify({ requestId, falKey }),
    });
    const data = await res.json();

    if (data.status === 'COMPLETED') {
      // Fetch actual result
      const resultAuthH = await labAuthHeaders();
      const resultRes = await fetch('/api/lab/result', {
        method: 'POST',
        headers: resultAuthH,
        body: JSON.stringify({ requestId, falKey }),
      });
      return (await resultRes.json()).data;
    }
    if (data.status === 'FAILED') {
      throw new Error(data.error || 'Queue job failed');
    }
  }
  throw new Error('Queue timeout');
}

// ── Styles ──

const btnStyle: React.CSSProperties = {
  padding: '5px 10px', fontSize: '11px', fontWeight: 600,
  background: '#1e293b', color: '#94a3b8', border: '1px solid #334155',
  borderRadius: '6px', cursor: 'pointer', whiteSpace: 'nowrap',
};

function catBtnStyle(active: boolean): React.CSSProperties {
  return {
    padding: '3px 7px', fontSize: '9px', fontWeight: 600,
    background: active ? '#7c3aed20' : 'transparent',
    color: active ? '#a78bfa' : '#64748b',
    border: `1px solid ${active ? '#7c3aed40' : 'transparent'}`,
    borderRadius: '4px', cursor: 'pointer',
  };
}

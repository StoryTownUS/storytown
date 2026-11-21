/* ═══════════════════════════════════════════════════════════════
   WORKFLOW ENGINE — Node-based pipeline execution
   ═══════════════════════════════════════════════════════════════
   Resolves $node.field.path variable references,
   topologically sorts nodes, and orchestrates execution.
   ═══════════════════════════════════════════════════════════════ */

// ── Types ──

export type NodeStatus = 'idle' | 'resolving' | 'queued' | 'running' | 'done' | 'error';
export type NodeType = 'run' | 'display' | 'input';

export interface WorkflowNode {
  id: string;
  type: NodeType;
  app?: string;                      // fal-ai/... or openrouter/... or utility/...
  depends: string[];                 // node IDs this depends on
  input: Record<string, any>;        // raw input with $node-xxx references
  fields?: Record<string, any>;      // output field mapping (display nodes)
  metadata: {
    position: { x: number; y: number };
    label?: string;
  };
  // Runtime state (not persisted in workflow JSON):
  status: NodeStatus;
  result?: any;
  error?: string;
  elapsed?: number;
  requestId?: string;                // for queue-based polling
}

export interface WorkflowSchema {
  input: Record<string, {
    name: string;
    label: string;
    type: string;
    required?: boolean;
    defaultValue?: any;
    examples?: any[];
  }>;
  output: Record<string, any>;
}

export interface Workflow {
  name: string;
  title?: string;
  nodes: Record<string, WorkflowNode>;
  output: Record<string, string>;
  schema?: WorkflowSchema;
  version?: string;
}

// ── Reference Resolution ──

const REF_PATTERN = /^\$(.+)$/;

/**
 * Resolves a single reference string like "$node-abc.images.0.url"
 * Returns the resolved value or the original string if not a reference.
 */
export function resolveReference(
  ref: string,
  nodeResults: Map<string, any>,
): any {
  const match = ref.match(REF_PATTERN);
  if (!match) return ref;

  const path = match[1];           // "node-abc.images.0.url"
  const parts = path.split('.');

  // First part is the node ID — but node IDs can contain slashes, underscores, hyphens
  // Strategy: try longest prefix that matches a known node ID
  let nodeId = '';
  let fieldPath: string[] = [];

  for (let i = parts.length; i >= 1; i--) {
    const candidate = parts.slice(0, i).join('.');
    if (nodeResults.has(candidate)) {
      nodeId = candidate;
      fieldPath = parts.slice(i);
      break;
    }
  }

  // Fallback: try with "/" separators (fal_ai/model/name format)
  if (!nodeId) {
    // Try treating underscores in first segment as potential node ID parts
    // e.g., "fal_ai/bytedance/seedream/v4/edit.images.0.url"
    for (let i = parts.length; i >= 1; i--) {
      const candidate = parts.slice(0, i).join('.');
      // Check with slash-converted version
      if (nodeResults.has(candidate.replace(/\./g, '/'))) {
        nodeId = candidate.replace(/\./g, '/');
        fieldPath = parts.slice(i);
        break;
      }
    }
  }

  if (!nodeId) {
    console.warn(`[Engine] Cannot resolve reference: ${ref} — no matching node found`);
    return ref;
  }

  const nodeResult = nodeResults.get(nodeId);
  if (nodeResult === undefined) return ref;

  // Walk the field path
  let value = nodeResult;
  for (const key of fieldPath) {
    if (value === null || value === undefined) return undefined;
    // Handle array index
    if (Array.isArray(value) && /^\d+$/.test(key)) {
      value = value[parseInt(key, 10)];
    } else if (typeof value === 'object') {
      value = value[key];
    } else {
      return undefined;
    }
  }

  return value;
}

/**
 * Deep-resolves all $references in a value (object, array, or string).
 */
export function resolveInputs(
  input: any,
  nodeResults: Map<string, any>,
): any {
  if (typeof input === 'string') {
    return resolveReference(input, nodeResults);
  }
  if (Array.isArray(input)) {
    return input.map(item => resolveInputs(item, nodeResults));
  }
  if (input !== null && typeof input === 'object') {
    const resolved: Record<string, any> = {};
    for (const [key, value] of Object.entries(input)) {
      resolved[key] = resolveInputs(value, nodeResults);
    }
    return resolved;
  }
  return input;
}

// ── Topological Sort ──

/**
 * Returns node IDs in execution order (dependencies first).
 * Throws if there's a cycle.
 */
export function topologicalSort(nodes: Record<string, WorkflowNode>): string[] {
  const sorted: string[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();

  function visit(id: string) {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Cycle detected in workflow at node: ${id}`);
    }
    visiting.add(id);
    const node = nodes[id];
    if (node) {
      for (const dep of node.depends) {
        if (nodes[dep]) visit(dep);
      }
    }
    visiting.delete(id);
    visited.add(id);
    sorted.push(id);
  }

  for (const id of Object.keys(nodes)) {
    visit(id);
  }

  return sorted;
}

// ── Dependency Check ──

/**
 * Checks if all dependencies of a node are satisfied (status === 'done').
 */
export function canExecute(
  node: WorkflowNode,
  nodes: Record<string, WorkflowNode>,
): boolean {
  return node.depends.every(depId => {
    const dep = nodes[depId];
    return dep && dep.status === 'done';
  });
}

/**
 * Returns all nodes that can be executed right now
 * (all dependencies satisfied, node is idle).
 */
export function getReadyNodes(nodes: Record<string, WorkflowNode>): WorkflowNode[] {
  return Object.values(nodes).filter(
    node => node.status === 'idle' && node.type === 'run' && canExecute(node, nodes),
  );
}

// ── Node Execution ──

export type ExecuteNodeFn = (
  node: WorkflowNode,
  resolvedInput: Record<string, any>,
) => Promise<any>;

/**
 * Executes a single node: resolves inputs, calls the executor, stores result.
 */
export async function executeNode(
  node: WorkflowNode,
  _nodes: Record<string, WorkflowNode>,
  nodeResults: Map<string, any>,
  executor: ExecuteNodeFn,
  onStatusChange?: (nodeId: string, status: NodeStatus, result?: any, error?: string) => void,
): Promise<void> {
  const updateStatus = (status: NodeStatus, result?: any, error?: string) => {
    node.status = status;
    if (result !== undefined) node.result = result;
    if (error !== undefined) node.error = error;
    onStatusChange?.(node.id, status, result, error);
  };

  try {
    updateStatus('resolving');
    const resolvedInput = resolveInputs(node.input, nodeResults);

    updateStatus('running');
    const startTime = Date.now();
    const result = await executor(node, resolvedInput);
    node.elapsed = Date.now() - startTime;

    nodeResults.set(node.id, result);
    updateStatus('done', result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    updateStatus('error', undefined, msg);
    throw err;
  }
}

// ── Full Workflow Execution ──

/**
 * Executes an entire workflow in topological order.
 * Input node results should be pre-populated in nodeResults.
 */
export async function executeWorkflow(
  workflow: Workflow,
  inputValues: Record<string, any>,
  executor: ExecuteNodeFn,
  onStatusChange?: (nodeId: string, status: NodeStatus, result?: any, error?: string) => void,
  options?: { parallel?: boolean; signal?: AbortSignal },
): Promise<Map<string, any>> {
  const nodeResults = new Map<string, any>();
  const nodes = workflow.nodes;

  // Populate input node
  nodeResults.set('input', inputValues);
  if (nodes['input']) {
    nodes['input'].status = 'done';
    nodes['input'].result = inputValues;
  }

  const order = topologicalSort(nodes);

  if (options?.parallel) {
    // Parallel execution: run nodes as soon as deps are satisfied
    const completed = new Set<string>(['input']);
    const running = new Map<string, Promise<void>>();

    while (completed.size < order.length) {
      if (options.signal?.aborted) throw new Error('Workflow cancelled');

      // Find nodes ready to run
      const ready = order.filter(
        id => !completed.has(id) && !running.has(id) &&
        nodes[id]?.type === 'run' &&
        nodes[id]?.depends.every(dep => completed.has(dep)),
      );

      // Start ready nodes
      for (const id of ready) {
        const node = nodes[id];
        if (!node) continue;
        const promise = executeNode(node, nodes, nodeResults, executor, onStatusChange)
          .then(() => { completed.add(id); running.delete(id); })
          .catch(() => { completed.add(id); running.delete(id); });
        running.set(id, promise);
      }

      // Also mark display nodes as done when their deps are satisfied
      for (const id of order) {
        const node = nodes[id];
        if (node?.type === 'display' && !completed.has(id) &&
            node.depends.every(dep => completed.has(dep))) {
          node.status = 'done';
          // Resolve display fields
          if (node.fields) {
            node.result = resolveInputs(node.fields, nodeResults);
            nodeResults.set(id, node.result);
          }
          completed.add(id);
          onStatusChange?.(id, 'done', node.result);
        }
      }

      if (running.size > 0) {
        await Promise.race(running.values());
      } else if (completed.size < order.length) {
        // No more runnable nodes — remaining must be blocked by errors
        break;
      }
    }
  } else {
    // Sequential execution
    for (const id of order) {
      if (options?.signal?.aborted) throw new Error('Workflow cancelled');
      const node = nodes[id];
      if (!node || node.type === 'input') continue;

      if (node.type === 'display') {
        node.status = 'done';
        if (node.fields) {
          node.result = resolveInputs(node.fields, nodeResults);
          nodeResults.set(id, node.result);
        }
        onStatusChange?.(id, 'done', node.result);
        continue;
      }

      await executeNode(node, nodes, nodeResults, executor, onStatusChange);
    }
  }

  return nodeResults;
}

// ── Workflow Import ──

/**
 * Parses a fal.ai workflow JSON and normalizes it into our Workflow format.
 * Handles both clean and raw (with OpenAPI metadata) formats.
 */
export function importFalWorkflow(raw: any): Workflow {
  const contents = raw.contents || raw;
  const nodes: Record<string, WorkflowNode> = {};

  for (const [id, rawNode] of Object.entries(contents.nodes || {})) {
    const n = rawNode as any;
    nodes[id] = {
      id,
      type: n.type || 'run',
      app: n.app || undefined,
      depends: n.depends || [],
      input: n.input || {},
      fields: n.fields || undefined,
      metadata: {
        position: n.metadata?.position || { x: 0, y: 0 },
        label: n.data?.node?.title || n.app?.split('/').pop() || id,
      },
      status: 'idle',
    };
  }

  return {
    name: contents.name || raw.name || 'imported',
    title: raw.title || contents.name || 'Imported Workflow',
    nodes,
    output: contents.output || {},
    schema: contents.schema || undefined,
    version: contents.version || '1',
  };
}

// ── Workflow Serialization ──

/**
 * Serializes a workflow to JSON for saving (strips runtime state).
 */
export function serializeWorkflow(workflow: Workflow): any {
  const nodes: Record<string, any> = {};
  for (const [id, node] of Object.entries(workflow.nodes)) {
    nodes[id] = {
      type: node.type,
      id: node.id,
      depends: node.depends,
      input: node.input,
      ...(node.app && { app: node.app }),
      ...(node.fields && { fields: node.fields }),
      metadata: node.metadata,
    };
  }

  return {
    name: workflow.name,
    title: workflow.title,
    contents: {
      name: workflow.name,
      nodes,
      output: workflow.output,
      schema: workflow.schema,
      version: workflow.version || '1',
    },
  };
}

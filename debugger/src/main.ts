/* ═══════════════════════════════════════════════════════════════
   Story Town — Pipeline Debugger: Main Entry
   Canvas-based node graph with SSE real-time events
   ═══════════════════════════════════════════════════════════════ */

// ── Types (mirror server-side) ──

interface SubNodeDef {
    name: string;
    description: string;
    file: string;
}

interface NodeDef {
    id: string;
    name: string;
    description: string;
    category: 'agent' | 'engine' | 'provider' | 'store';
    inputs: string[];
    outputs: string[];
    position: { x: number; y: number };
    subNodes?: SubNodeDef[];
    hasPrompt?: boolean;
    frozen?: boolean;
}

interface WireDef {
    from: string;
    to: string;
    label: string;
}

interface PipelineEvent {
    id: string;
    timestamp: number;
    type: 'node:start' | 'node:output' | 'node:done' | 'node:error' | 'wire:data';
    nodeId: string;
    nodeName: string;
    shotIndex?: number;
    input?: Record<string, unknown>;
    output?: Record<string, unknown>;
    added?: string[];
    dropped?: string[];
    durationMs?: number;
    estimatedCost?: number;
    error?: string;
    wireFrom?: string;
    wireTo?: string;
    promptSnapshot?: string;
}

// ── State ──

let nodes: NodeDef[] = [];
let wires: WireDef[] = [];
let events: PipelineEvent[] = [];
let nodeStatus: Map<string, 'idle' | 'running' | 'success' | 'error'> = new Map();
let nodeLastEvent: Map<string, PipelineEvent> = new Map();
let selectedNodeId: string | null = null;
let selectedWireId: string | null = null;
let coloredWires = true;  // Toggle for gradient-colored wires

// Camera (pan & zoom)
let camX = 0;
let camY = 0;
let camZoom = 1;
let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;
let dragCamStartX = 0;
let dragCamStartY = 0;

// Node dragging
let draggedNode: NodeDef | null = null;
let dragNodeOffsetX = 0;
let dragNodeOffsetY = 0;

// Node dimensions
const NODE_W = 220;
const NODE_H = 110;

// Category colors
const CATEGORY_COLORS: Record<string, string> = {
    agent: '#8b5cf6',
    engine: '#3b82f6',
    provider: '#10b981',
    store: '#f59e0b',
};

const STATUS_COLORS: Record<string, string> = {
    idle: '#4a4d5a',
    running: '#f59e0b',
    success: '#10b981',
    error: '#ef4444',
};

/* ─── Type Glossary — click a type name to see what it contains ─── */
const TYPE_GLOSSARY: Record<string, string> = {
    'StoryScene[]': '{ id, location, timeOfDay, characters[], beats[{ subject, action, emotion, props[] }], dialogue[{ character, text, type }], props[], continuity{ wardrobe[], visibleProps[], carryOvers[] }, emotionalTone, dramaticPurpose, summary }',
    'StoryScene[] (Scene Graph)': '{ id, location, timeOfDay, characters[], beats[{ subject, action, emotion, props[] }], dialogue[{ character, text, type }], props[], continuity{ wardrobe[], visibleProps[], carryOvers[] }, emotionalTone, dramaticPurpose, summary }',
    'BeatSheet[]': '{ id, label, type (hook|setup|build|climax|resolve), summary, emotionalTarget }',
    'NarrativeConfig (includes prompt + all creative directives)': '{ systemPrompt, userPrompt, model, temperature, tone, style, emotionalArc, pacing, risk, template, wordBudget }',
    'ShotSkeleton[]': '{ shotNumber, sceneId, beatIndex, shotType (wide|medium|close|insert|establishing), cameraMovement, durationSeconds, spatialContext{ subjectPosition, angleHint } }',
    'ProductionBibles (characters, locations, objects, worldContext)': '{ characters: CharacterBible[], locations: LocationBible[], objects: ObjectBible[], worldContext{ era, region, architecturalStyle, colorPalette, atmosphere, season } }',
    'ProductionBibles': '{ characters: CharacterBible[], locations: LocationBible[], objects: ObjectBible[], worldContext{ era, region, architecturalStyle, colorPalette, atmosphere, season } }',
    'CharacterBible[]': '{ id, name, appearance{ hair, clothing, age, distinguishing }, personality, imageUrl?, shotIds[] }',
    'LocationBible[]': '{ id, name, environment (int/ext), timeOfDay, keyFeatures[], angles[], zones[], shotIds[] }',
    'CinematographyPlan': '{ shots: ShotCinematography[], overallNotes } — per-shot emotion, power dynamic, composition tools, camera decisions',
    'CompiledPrompt': '{ prompt (final string), sections{ camera, composition, subject, action, environment, emotion, technical }, appliedRules[], warnings[] }',
    'Shot': '{ shotNumber, sceneId, beatType, action, subjectDescription, setting, emotion, visualPrompt, durationSeconds, grammarLock{ framing, angle, movement, subjectScale, composition } }',
    'Screenplay text': 'Plain text formatted as a screenplay — scene headings, action lines, character names, dialogue blocks',
    'Enriched screenplay': 'Plain text formatted as a screenplay — scene headings, action lines, character names, dialogue blocks',
    'WorldContext': '{ era, region, architecturalStyle, colorPalette, atmosphere, season }',
    'VisualStyle': '{ medium, realismLevel, textureHints[], visualTone }',
    'NarrativeConfig (template, tone, style, pacing, budgets, arc, risk)': '{ template, duration, totalWordBudget, beatWordBudgets[], targetBeatCount, toneDirectives[], styleDirectives[], riskDirectives[], pacingDirectives[], pacing, keywords[], facts[], platform, language, topic, storyMode, contentType, storyVision, visualTone, sourceMode }',
    'System Prompt (text)': 'The system-level instructions sent to the LLM — defines its role as a screenwriter, the output format (StoryScene[]), style rules, and pacing constraints. Built by prompt-builder.ts from NarrativeConfig.',
    'User Prompt (text)': 'The user-level prompt sent to the LLM — contains the topic, story vision, emotional arc, word budgets, facts to include, and the template structure. Built by prompt-builder.ts from NarrativeConfig.',
    'ConsoleFormState (prompt + settings + sliders + photos)': '{ anchor{ topic, projectName, storyVision, visualTone, keywords[], sourceMode, uploadedPhotos[] }, constraints{ duration, language, platform, mustIncludeFacts[] }, creative{ sliders{ tone, energy, humor, style, detail }, emotionalArc, pacing, riskMode, structureType } }',
    'CompiledPrompt (final prompt string, sections breakdown, applied/dropped rules, warnings)': '{ prompt (final string), sections{ camera, composition, subject, action, environment, emotion, technical }, appliedRules[], warnings[] }',
};

// ── DOM refs ──

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const statusEl = document.getElementById('connection-status')!;
const counterEl = document.getElementById('event-counter')!;
const inspectorEl = document.getElementById('inspector')!;
const inspTitleEl = document.getElementById('inspector-title')!;
const inspBodyEl = document.getElementById('inspector-body')!;
const inspCloseEl = document.getElementById('inspector-close')!;
const btnClear = document.getElementById('btn-clear')!;
const btnFit = document.getElementById('btn-fit')!;
const btnWires = document.getElementById('btn-wires')!;

// ── Canvas Setup ──

function resizeCanvas() {
    const rect = canvas.parentElement!.getBoundingClientRect();
    canvas.width = rect.width * devicePixelRatio;
    canvas.height = rect.height * devicePixelRatio;
    canvas.style.width = rect.width + 'px';
    canvas.style.height = rect.height + 'px';
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    draw();
}

window.addEventListener('resize', resizeCanvas);

// ── Drawing ──

function draw() {
    const w = canvas.width / devicePixelRatio;
    const h = canvas.height / devicePixelRatio;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(camX, camY);
    ctx.scale(camZoom, camZoom);

    // Draw grid
    drawGrid(w, h);

    // Draw wires first (behind nodes)
    for (const wire of wires) {
        drawWire(wire);
    }

    // Draw nodes
    for (const node of nodes) {
        drawNode(node);
    }

    ctx.restore();
}

function drawGrid(w: number, h: number) {
    const gridSize = 40;
    ctx.strokeStyle = '#1a1d2720';
    ctx.lineWidth = 0.5;

    const startX = Math.floor(-camX / camZoom / gridSize) * gridSize - gridSize;
    const startY = Math.floor(-camY / camZoom / gridSize) * gridSize - gridSize;
    const endX = startX + (w / camZoom) + gridSize * 2;
    const endY = startY + (h / camZoom) + gridSize * 2;

    for (let x = startX; x < endX; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
        ctx.stroke();
    }
    for (let y = startY; y < endY; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
        ctx.stroke();
    }
}

function drawNode(node: NodeDef) {
    const x = node.position.x;
    const y = node.position.y;
    const status = nodeStatus.get(node.id) || 'idle';
    const isSelected = selectedNodeId === node.id;
    const isDragged = draggedNode?.id === node.id;
    const catColor = CATEGORY_COLORS[node.category] || '#4a4d5a';
    const statusColor = STATUS_COLORS[status];
    const isFrozen = !!(node as any).frozen;

    // Global opacity for frozen nodes
    if (isFrozen) {
        ctx.globalAlpha = 0.45;
    }

    // Drop shadow for dragged node
    if (isDragged) {
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = 20;
        ctx.shadowOffsetX = 4;
        ctx.shadowOffsetY = 4;
    }

    // Node background
    ctx.fillStyle = isFrozen ? '#0d0e12' : (isSelected || isDragged ? '#1e2130' : '#13151b');
    ctx.strokeStyle = isFrozen ? '#1a1d2a' : (isSelected || isDragged ? catColor : '#2a2d3a');
    ctx.lineWidth = isSelected || isDragged ? 2 : 1;

    roundRect(ctx, x, y, NODE_W, NODE_H, 8);
    ctx.fill();
    ctx.stroke();

    // Reset shadow
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    // Diagonal stripe overlay for frozen nodes
    if (isFrozen) {
        ctx.save();
        ctx.beginPath();
        roundRect(ctx, x, y, NODE_W, NODE_H, 8);
        ctx.clip();
        ctx.strokeStyle = '#ffffff08';
        ctx.lineWidth = 1;
        for (let i = -NODE_H; i < NODE_W + NODE_H; i += 12) {
            ctx.beginPath();
            ctx.moveTo(x + i, y);
            ctx.lineTo(x + i - NODE_H, y + NODE_H);
            ctx.stroke();
        }
        ctx.restore();
    }

    // Status indicator bar (top)
    ctx.fillStyle = isFrozen ? '#333' : statusColor;
    roundRectTop(ctx, x, y, NODE_W, 4, 8);
    ctx.fill();

    // ── TRAFFIC LIGHT — big dot top-right corner ──
    const tlX = x + NODE_W - 16;
    const tlY = y + 16;
    const tlR = 7;
    const TRAFFIC_COLORS: Record<string, string> = {
        idle: '#ef4444',    // RED — never fired
        running: '#f59e0b', // YELLOW — in progress
        success: '#22c55e', // GREEN — completed ok
        error: '#f97316',   // ORANGE — something went wrong
    };
    const tlColor = isFrozen ? '#555' : (TRAFFIC_COLORS[status] || TRAFFIC_COLORS.idle);

    // Outer glow
    ctx.beginPath();
    ctx.arc(tlX, tlY, tlR + 3, 0, Math.PI * 2);
    ctx.fillStyle = tlColor + '30';
    ctx.fill();

    // Main dot
    ctx.beginPath();
    ctx.arc(tlX, tlY, tlR, 0, Math.PI * 2);
    ctx.fillStyle = tlColor;
    ctx.fill();

    // Bright center highlight
    ctx.beginPath();
    ctx.arc(tlX - 1.5, tlY - 1.5, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fill();

    // Running glow (skip for frozen)
    if (status === 'running' && !isFrozen) {
        ctx.shadowColor = STATUS_COLORS.running;
        ctx.shadowBlur = 12;
        ctx.fillStyle = 'transparent';
        roundRect(ctx, x, y, NODE_W, NODE_H, 8);
        ctx.fill();
        ctx.shadowBlur = 0;
    }

    // Category badge + frozen snowflake
    const badgeText = isFrozen ? `❄️ ${node.category.toUpperCase()}` : node.category.toUpperCase();
    const badgeWidth = badgeText.length * 6 + 12;
    ctx.fillStyle = isFrozen ? '#33333340' : catColor + '30';
    roundRect(ctx, x + 8, y + 12, badgeWidth, 16, 3);
    ctx.fill();
    ctx.fillStyle = isFrozen ? '#666' : catColor;
    ctx.font = '500 9px "JetBrains Mono", monospace';
    ctx.fillText(badgeText, x + 14, y + 23);

    // Prompt badge — shows which nodes carry text signals (left of traffic light)
    if ((node as any).hasPrompt && !isFrozen) {
        const badgeX = x + NODE_W - 40;
        const badgeY = y + 10;
        ctx.font = '12px sans-serif';
        ctx.fillStyle = '#c4b5fd';
        ctx.fillText('💬', badgeX, badgeY + 12);
    }

    // Node name
    ctx.fillStyle = isFrozen ? '#666' : '#e2e4ea';
    ctx.font = '600 12px Inter, sans-serif';
    ctx.fillText(truncate(node.name, 28), x + 10, y + 46);

    // Description (1 line)
    ctx.fillStyle = isFrozen ? '#444' : '#6b7280';
    ctx.font = '400 10px Inter, sans-serif';
    ctx.fillText(truncate(node.description, 35), x + 10, y + 62);

    // Stats row (duration + cost) — skip for frozen
    const lastEvt = nodeLastEvent.get(node.id);
    if (lastEvt && !isFrozen) {
        ctx.font = '400 9px "JetBrains Mono", monospace';
        if (lastEvt.durationMs != null) {
            ctx.fillStyle = '#6b7280';
            ctx.fillText(`${lastEvt.durationMs}ms`, x + 10, y + 82);
        }
        if (lastEvt.estimatedCost != null) {
            ctx.fillStyle = '#6b7280';
            ctx.fillText(`$${lastEvt.estimatedCost.toFixed(4)}`, x + 80, y + 82);
        }
        // Added/Dropped counts
        if (lastEvt.added?.length) {
            ctx.fillStyle = '#10b981';
            ctx.fillText(`+${lastEvt.added.length}`, x + 150, y + 82);
        }
        if (lastEvt.dropped?.length) {
            ctx.fillStyle = '#ef4444';
            ctx.fillText(`-${lastEvt.dropped.length}`, x + 180, y + 82);
        }
    }

    // Input/output port dots
    const inputCount = node.inputs.length;
    const outputCount = node.outputs.length;

    // Left ports (inputs)
    for (let i = 0; i < Math.min(inputCount, 4); i++) {
        const py = y + 30 + i * 18;
        ctx.beginPath();
        ctx.arc(x - 4, py, 4, 0, Math.PI * 2);
        ctx.fillStyle = isFrozen ? '#333' : '#3b82f680';
        ctx.fill();
    }

    // Right ports (outputs)
    for (let i = 0; i < Math.min(outputCount, 4); i++) {
        const py = y + 30 + i * 18;
        ctx.beginPath();
        ctx.arc(x + NODE_W + 4, py, 4, 0, Math.PI * 2);
        ctx.fillStyle = isFrozen ? '#333' : '#10b98180';
        ctx.fill();
    }

    // Restore opacity
    if (isFrozen) {
        ctx.globalAlpha = 1;
    }
}

function drawWire(wire: WireDef) {
    const fromNode = nodes.find(n => n.id === wire.from);
    const toNode = nodes.find(n => n.id === wire.to);
    if (!fromNode || !toNode) return;

    const x1 = fromNode.position.x + NODE_W + 4;
    const y1 = fromNode.position.y + NODE_H / 2;
    const x2 = toNode.position.x - 4;
    const y2 = toNode.position.y + NODE_H / 2;

    // Bezier curve — fluid, organic feel
    const dx = Math.abs(x2 - x1);
    const dy = y2 - y1;
    const cpOffset = Math.max(dx * 0.4, 80);  // generous horizontal offset for curved look
    const cpVertical = dy * 0.15;               // subtle vertical sway for organic feel

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.bezierCurveTo(
        x1 + cpOffset, y1 + cpVertical,
        x2 - cpOffset, y2 - cpVertical,
        x2, y2
    );

    // Check if this wire is active (data recently flowed)
    const isActive = events.some(e =>
        e.type === 'wire:data' && e.wireFrom === wire.from && e.wireTo === wire.to &&
        Date.now() - e.timestamp < 5000
    );

    // Determine relationship to selected node/wire
    const isSelectedWire = selectedWireId === `${wire.from}->${wire.to}`;
    const isInputToSelected = selectedNodeId && wire.to === selectedNodeId;
    const isOutputFromSelected = selectedNodeId && wire.from === selectedNodeId;
    const isRelated = isInputToSelected || isOutputFromSelected || isSelectedWire;

    if (isActive) {
        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 2.5;
        ctx.shadowColor = '#60a5fa';
        ctx.shadowBlur = 8;
    } else if (coloredWires) {
        // Gradient: cyan (source) → amber (destination) — always visible
        const grad = ctx.createLinearGradient(x1, y1, x2, y2);

        if (isInputToSelected) {
            // Bright cyan for input wires to selected node
            grad.addColorStop(0, '#22d3ee90');
            grad.addColorStop(1, '#22d3ee');
            ctx.lineWidth = 2.5;
            ctx.shadowColor = '#22d3ee';
            ctx.shadowBlur = 6;
        } else if (isOutputFromSelected) {
            // Bright amber for output wires from selected node
            grad.addColorStop(0, '#f59e0b');
            grad.addColorStop(1, '#f59e0b90');
            ctx.lineWidth = 2.5;
            ctx.shadowColor = '#f59e0b';
            ctx.shadowBlur = 6;
        } else if (isSelectedWire) {
            // Bright white/blue for the specifically selected wire
            grad.addColorStop(0, '#60a5fa');
            grad.addColorStop(1, '#60a5fa');
            ctx.lineWidth = 3;
            ctx.shadowColor = '#60a5fa';
            ctx.shadowBlur = 8;
        } else if ((selectedNodeId || selectedWireId) && !isRelated) {
            // Dim when a node/wire is selected but this wire is unrelated
            grad.addColorStop(0, '#22d3ee18');
            grad.addColorStop(1, '#f59e0b18');
            ctx.lineWidth = 1;
            ctx.shadowBlur = 0;
        } else {
            // Default: visible gradient at moderate opacity
            grad.addColorStop(0, '#22d3ee60');
            grad.addColorStop(1, '#f59e0b60');
            ctx.lineWidth = 1.5;
            ctx.shadowBlur = 0;
        }
        ctx.strokeStyle = grad;
    } else {
        // Neutral mode (toggle off)
        if (isInputToSelected) {
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 2;
            ctx.shadowColor = '#22d3ee';
            ctx.shadowBlur = 6;
        } else if (isOutputFromSelected) {
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 2;
            ctx.shadowColor = '#f59e0b';
            ctx.shadowBlur = 6;
        } else if (isSelectedWire) {
            ctx.strokeStyle = '#60a5fa';
            ctx.lineWidth = 3;
            ctx.shadowColor = '#60a5fa';
            ctx.shadowBlur = 8;
        } else if ((selectedNodeId || selectedWireId) && !isRelated) {
            ctx.strokeStyle = '#3b82f615';
            ctx.lineWidth = 1;
            ctx.shadowBlur = 0;
        } else {
            ctx.strokeStyle = '#3b82f630';
            ctx.lineWidth = 1.5;
            ctx.shadowBlur = 0;
        }
    }

    ctx.stroke();
    ctx.shadowBlur = 0;

    // Arrowhead at the target end
    const showArrow = coloredWires || isRelated || isActive || (!selectedNodeId && !selectedWireId);
    if (showArrow) {
        const arrowSize = 6;
        const angle = Math.atan2(y2 - y1, x2 - x1);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - arrowSize * Math.cos(angle - 0.4), y2 - arrowSize * Math.sin(angle - 0.4));
        ctx.lineTo(x2 - arrowSize * Math.cos(angle + 0.4), y2 - arrowSize * Math.sin(angle + 0.4));
        ctx.closePath();
        const dimmed = (selectedNodeId || selectedWireId) && !isRelated && !isActive;
        ctx.fillStyle = dimmed ? '#f59e0b15' : isSelectedWire ? '#60a5fa' : '#f59e0b';
        ctx.fill();
    }

    // Wire label (small, centered on the curve)
    if (camZoom > 0.6) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        ctx.fillStyle = isSelectedWire ? '#ffffff' : isRelated ? '#94a3b8' : '#4a4d5a';
        ctx.font = isSelectedWire ? '700 9px "JetBrains Mono", monospace' : '400 8px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(truncate(wire.label, 25), mx, my - 4);
        ctx.textAlign = 'left';
    }
}

// ── Helpers ──

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function roundRectTop(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function truncate(str: string, max: number): string {
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

// ── Mouse Interaction ──

function screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
        x: (sx - camX) / camZoom,
        y: (sy - camY) / camZoom,
    };
}

function nodeAtPoint(wx: number, wy: number): NodeDef | null {
    // Check in reverse order (topmost first)
    for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        if (wx >= n.position.x && wx <= n.position.x + NODE_W &&
            wy >= n.position.y && wy <= n.position.y + NODE_H) {
            return n;
        }
    }
    return null;
}

function wireAtPoint(wx: number, wy: number): WireDef | null {
    // Check if point is near the wire's midpoint label
    for (const wire of wires) {
        const from = nodes.find(n => n.id === wire.from);
        const to = nodes.find(n => n.id === wire.to);
        if (!from || !to) continue;
        
        const x1 = from.position.x + NODE_W;
        const y1 = from.position.y + NODE_H / 2 + 10;
        const x2 = to.position.x;
        const y2 = to.position.y + NODE_H / 2;
        
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        
        // Approximate hit box around the midpoint label
        const dist = Math.hypot(wx - mx, wy - my);
        if (dist < 30) return wire;
    }
    return null;
}

canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const { x, y } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const node = nodeAtPoint(x, y);

    if (node) {
        // Start dragging a node
        draggedNode = node;
        dragNodeOffsetX = x - node.position.x;
        dragNodeOffsetY = y - node.position.y;
        selectedNodeId = node.id;
        showInspector(node);
        canvas.style.cursor = 'grabbing';
    } else {
        // Start panning the canvas
        isDragging = true;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        dragCamStartX = camX;
        dragCamStartY = camY;
    }
});

canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const { x, y } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);

    if (draggedNode) {
        // Dragging a node — update its position
        draggedNode.position.x = x - dragNodeOffsetX;
        draggedNode.position.y = y - dragNodeOffsetY;
        draw();
        return;
    }

    if (isDragging) {
        // Panning the canvas
        camX = dragCamStartX + (e.clientX - dragStartX);
        camY = dragCamStartY + (e.clientY - dragStartY);
        draw();
        return;
    }

    // Hover cursor — show 'move' when over a node
    const hovered = nodeAtPoint(x, y);
    canvas.style.cursor = hovered ? 'move' : 'grab';
});

canvas.addEventListener('mouseup', (e) => {
    if (draggedNode) {
        // Finished dragging a node — save positions
        draggedNode = null;
        canvas.style.cursor = 'grab';
        saveNodePositions();
        draw();
        return;
    }

    const moved = Math.abs(e.clientX - dragStartX) + Math.abs(e.clientY - dragStartY);
    isDragging = false;

    // If it was a click (not a drag), select/deselect
    if (moved < 5) {
        const rect = canvas.getBoundingClientRect();
        const { x, y } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        const node = nodeAtPoint(x, y);
        if (node) {
            selectedNodeId = node.id;
            selectedWireId = null;
            showInspector(node);
        } else {
            const wire = wireAtPoint(x, y);
            if (wire) {
                selectedWireId = `${wire.from}->${wire.to}`;
                selectedNodeId = null;
                showWireInspector(wire);
            } else {
                selectedNodeId = null;
                selectedWireId = null;
                hideInspector();
            }
        }
        draw();
    }
});

canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const oldZoom = camZoom;
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    camZoom = Math.max(0.2, Math.min(3, camZoom * delta));

    // Zoom toward mouse position
    camX = mx - (mx - camX) * (camZoom / oldZoom);
    camY = my - (my - camY) * (camZoom / oldZoom);

    draw();
}, { passive: false });

// ── Inspector Panel ──

function showInspector(node: NodeDef) {
    inspectorEl.classList.remove('hidden');
    inspTitleEl.textContent = node.name;

    const catColor = CATEGORY_COLORS[node.category] || '#4a4d5a';
    const status = nodeStatus.get(node.id) || 'idle';
    const lastEvt = nodeLastEvent.get(node.id);
    const nodeEvents = events.filter(e => e.nodeId === node.id).slice(-20);

    let html = '';

    // Category + Status
    html += `<div class="insp-section">
        <span class="insp-badge ${node.category}">${node.category}</span>
        <span class="insp-badge" style="background:${STATUS_COLORS[status]}20;color:${STATUS_COLORS[status]}">${status}</span>
    </div>`;

    // Description
    html += `<div class="insp-section">
        <div class="insp-section-title">📝 Description</div>
        <div class="insp-description" style="border-left-color:${catColor}">${node.description}</div>
    </div>`;

    // Stats
    if (lastEvt) {
        html += `<div class="insp-section"><div class="insp-stat-row">
            <div class="insp-stat"><div class="label">Duration</div><div class="value">${lastEvt.durationMs != null ? lastEvt.durationMs + 'ms' : '—'}</div></div>
            <div class="insp-stat"><div class="label">Cost</div><div class="value">${lastEvt.estimatedCost != null ? '$' + lastEvt.estimatedCost.toFixed(4) : '—'}</div></div>
        </div></div>`;
    }

    // Inputs
    html += `<div class="insp-section">
        <div class="insp-section-title">📥 Inputs</div>
        <ul class="insp-list">${node.inputs.map(i => {
            const glossary = TYPE_GLOSSARY[i];
            if (glossary) {
                return `<li class="type-clickable" onclick="this.classList.toggle('expanded')">
                    <span class="type-name">${i}</span>
                    <div class="type-detail">${escapeHtml(glossary)}</div>
                </li>`;
            }
            return `<li>${i}</li>`;
        }).join('')}</ul>
    </div>`;

    // Outputs
    html += `<div class="insp-section">
        <div class="insp-section-title">📤 Outputs</div>
        <ul class="insp-list">${node.outputs.map(o => {
            const glossary = TYPE_GLOSSARY[o];
            if (glossary) {
                return `<li class="type-clickable" onclick="this.classList.toggle('expanded')">
                    <span class="type-name">${o}</span>
                    <div class="type-detail">${escapeHtml(glossary)}</div>
                </li>`;
            }
            return `<li>${o}</li>`;
        }).join('')}</ul>
    </div>`;

    // Sub-nodes (internal functions)
    if (node.subNodes?.length) {
        html += `<div class="insp-section">
            <div class="insp-section-title">🔬 Internal Functions (${node.subNodes.length})</div>
            <div class="insp-subnodes">
                ${node.subNodes.map(s => `<div class="insp-subnode">
                    <div class="subnode-name">${s.name}</div>
                    <div class="subnode-desc">${s.description}</div>
                    <div class="subnode-file">${s.file}</div>
                </div>`).join('')}
            </div>
        </div>`;
    }

    // Added / Dropped
    if (lastEvt?.added?.length) {
        html += `<div class="insp-section">
            <div class="insp-section-title">➕ Added at this step</div>
            <ul class="insp-list">${lastEvt.added.map(a => `<li class="added">${a}</li>`).join('')}</ul>
        </div>`;
    }
    if (lastEvt?.dropped?.length) {
        html += `<div class="insp-section">
            <div class="insp-section-title">➖ Dropped at this step</div>
            <ul class="insp-list">${lastEvt.dropped.map(d => `<li class="dropped">${d}</li>`).join('')}</ul>
        </div>`;
    }

    // Prompt snapshot
    if (lastEvt?.promptSnapshot) {
        html += `<div class="insp-section">
            <div class="insp-section-title">💬 Prompt at this stage</div>
            <div class="insp-prompt">${escapeHtml(lastEvt.promptSnapshot)}</div>
        </div>`;
    }

    // Recent events for this node
    if (nodeEvents.length > 0) {
        html += `<div class="insp-section">
            <div class="insp-section-title">📋 Recent Events (${nodeEvents.length})</div>
            ${nodeEvents.map((e, idx) => {
                const time = new Date(e.timestamp).toLocaleTimeString();
                const cls = e.type === 'node:start' ? 'start' : e.type === 'node:done' ? 'done' : e.type === 'node:error' ? 'error' : '';
                const hasDetails = e.promptSnapshot || e.input || e.output;
                const detailId = `evt-detail-${node.id}-${idx}`;

                let detail = '';
                if (hasDetails) {
                    const parts: string[] = [];
                    if (e.promptSnapshot) {
                        parts.push(`<div class="evt-detail-label">💬 Prompt</div><div class="insp-prompt">${escapeHtml(e.promptSnapshot)}</div>`);
                    }
                    if (e.input) {
                        parts.push(`<div class="evt-detail-label">📥 Input</div><div class="insp-prompt">${escapeHtml(JSON.stringify(e.input, null, 2))}</div>`);
                    }
                    if (e.output) {
                        parts.push(`<div class="evt-detail-label">📤 Output</div><div class="insp-prompt">${escapeHtml(JSON.stringify(e.output, null, 2))}</div>`);
                    }
                    detail = `<div id="${detailId}" class="evt-detail hidden">${parts.join('')}</div>`;
                }

                const clickAttr = hasDetails
                    ? `style="cursor:pointer" onclick="document.getElementById('${detailId}').classList.toggle('hidden')"`
                    : '';

                return `<div class="insp-event ${cls}" ${clickAttr}><span class="time">${time}</span>${e.type}${e.shotIndex != null ? ` [shot ${e.shotIndex}]` : ''}${e.durationMs ? ` ${e.durationMs}ms` : ''}${e.error ? ` ❌ ${e.error}` : ''}${hasDetails ? ' ▸' : ''}</div>${detail}`;
            }).join('')}
        </div>`;
    }

    // Input/Output data (JSON expandable)
    if (lastEvt?.input) {
        html += `<div class="insp-section">
            <div class="insp-section-title">📥 Last Input Data</div>
            <div class="insp-prompt">${escapeHtml(JSON.stringify(lastEvt.input, null, 2))}</div>
        </div>`;
    }
    if (lastEvt?.output) {
        html += `<div class="insp-section">
            <div class="insp-section-title">📤 Last Output Data</div>
            <div class="insp-prompt">${escapeHtml(JSON.stringify(lastEvt.output, null, 2))}</div>
        </div>`;
    }

    inspBodyEl.innerHTML = html;
}

function showWireInspector(wire: WireDef) {
    inspectorEl.classList.remove('hidden');
    inspTitleEl.innerHTML = `🔌 Wire <small>(${wire.label})</small>`;

    const fromNode = nodes.find(n => n.id === wire.from);
    const toNode = nodes.find(n => n.id === wire.to);
    
    // Find wire events
    const wireEvents = events.filter(e => e.type === 'wire:data' && e.wireFrom === wire.from && e.wireTo === wire.to);
    const lastEvt = wireEvents.length ? wireEvents[wireEvents.length - 1] : null;

    let html = '';

    // Route
    html += `<div class="insp-section">
        <div class="insp-section-title">🛣️ Route</div>
        <div class="insp-description" style="font-family: monospace;">
            <span style="color: #22d3ee;">${fromNode?.name || wire.from}</span> <br/>
            ↓<br/>
            <span style="color: #f59e0b;">${toNode?.name || wire.to}</span>
        </div>
    </div>`;

    if (!lastEvt) {
        html += `<div class="insp-section"><div class="insp-description" style="font-style:italic; opacity: 0.7;">No data has flowed through this wire yet in this session.</div></div>`;
        inspBodyEl.innerHTML = html;
        return;
    }

    // Details/Stats
    html += `<div class="insp-section">
        <div class="insp-section-title">📊 Delivery Details</div>
        <div class="insp-stat-row">
            <div class="insp-stat"><div class="label">Time</div><div class="value">${new Date(lastEvt.timestamp).toLocaleTimeString()}</div></div>
            ${lastEvt.durationMs ? `<div class="insp-stat"><div class="label">Duration</div><div class="value">${lastEvt.durationMs}ms</div></div>` : ''}
        </div>
    </div>`;

    // Prompt snapshot
    if (lastEvt.promptSnapshot) {
        html += `<div class="insp-section">
            <div class="insp-section-title">💬 Prompt Snippet</div>
            <div class="insp-prompt">${escapeHtml(lastEvt.promptSnapshot)}</div>
        </div>`;
    }

    // Input/Output Maps (if any)
    if (lastEvt.output) {
        html += `<div class="insp-section">
            <div class="insp-section-title">📦 Data Payload</div>
            <div class="insp-prompt">${escapeHtml(JSON.stringify(lastEvt.output, null, 2))}</div>
        </div>`;
    }
    if (lastEvt.input) {
        html += `<div class="insp-section">
            <div class="insp-section-title">📥 Input</div>
            <div class="insp-prompt">${escapeHtml(JSON.stringify(lastEvt.input, null, 2))}</div>
        </div>`;
    }

    // History
    if (wireEvents.length > 1) {
        html += `<div class="insp-section">
            <div class="insp-section-title">📋 Flow History (${wireEvents.length})</div>
            ${wireEvents.map(e => {
                const time = new Date(e.timestamp).toLocaleTimeString();
                return `<div class="insp-event done"><span class="time">${time}</span> Data transferred${e.durationMs ? ` ${e.durationMs}ms` : ''}</div>`;
            }).join('')}
        </div>`;
    }

    inspBodyEl.innerHTML = html;
}

function hideInspector() {
    inspectorEl.classList.add('hidden');
}

function escapeHtml(str: string): string {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

inspCloseEl.addEventListener('click', () => {
    selectedNodeId = null;
    hideInspector();
    draw();
});

// ── Buttons ──

btnClear.addEventListener('click', () => {
    events = [];
    nodeStatus.clear();
    nodeLastEvent.clear();
    counterEl.textContent = '0 events';
    draw();
    if (selectedNodeId) {
        const node = nodes.find(n => n.id === selectedNodeId);
        if (node) showInspector(node);
    }
});

btnFit.addEventListener('click', fitToScreen);

btnWires.addEventListener('click', () => {
    coloredWires = !coloredWires;
    btnWires.classList.toggle('active', coloredWires);
    btnWires.textContent = coloredWires ? '🌈 Wires' : '⚡ Wires';
    draw();
});

function fitToScreen() {
    if (nodes.length === 0) return;
    const minX = Math.min(...nodes.map(n => n.position.x)) - 60;
    const minY = Math.min(...nodes.map(n => n.position.y)) - 60;
    const maxX = Math.max(...nodes.map(n => n.position.x + NODE_W)) + 60;
    const maxY = Math.max(...nodes.map(n => n.position.y + NODE_H)) + 60;

    const w = canvas.width / devicePixelRatio;
    const h = canvas.height / devicePixelRatio;
    const graphW = maxX - minX;
    const graphH = maxY - minY;

    camZoom = Math.min(w / graphW, h / graphH, 1.5);
    camX = (w - graphW * camZoom) / 2 - minX * camZoom;
    camY = (h - graphH * camZoom) / 2 - minY * camZoom;
    draw();
}

// ── SSE Connection ──

function connectSSE() {
    const source = new EventSource('/api/dev/pipeline-events');

    source.onopen = () => {
        statusEl.textContent = 'Connected';
        statusEl.className = 'connection-status connected';
    };

    source.onerror = () => {
        statusEl.textContent = 'Disconnected';
        statusEl.className = 'connection-status error';
        // Reconnect after 3s
        setTimeout(connectSSE, 3000);
    };

    source.onmessage = (e) => {
        try {
            const data = JSON.parse(e.data);

            // Init message with node/wire registry
            if (data.type === 'init') {
                nodes = data.nodes;
                wires = data.wires;
                restoreNodePositions();  // Apply saved positions
                fitToScreen();
                return;
            }

            // Pipeline event
            const event = data as PipelineEvent;
            events.push(event);
            if (events.length > 1000) events = events.slice(-1000);

            // Update node status
            if (event.type === 'node:start') {
                nodeStatus.set(event.nodeId, 'running');
            } else if (event.type === 'node:done') {
                nodeStatus.set(event.nodeId, 'success');
                nodeLastEvent.set(event.nodeId, event);
            } else if (event.type === 'node:error') {
                nodeStatus.set(event.nodeId, 'error');
                nodeLastEvent.set(event.nodeId, event);
            }

            counterEl.textContent = `${events.length} events`;

            // ── Live Log: append this event ──
            appendLogLine(event);

            // Refresh inspector if watching this node
            if (selectedNodeId === event.nodeId || selectedNodeId === event.wireFrom || selectedNodeId === event.wireTo) {
                const node = nodes.find(n => n.id === selectedNodeId);
                if (node) showInspector(node);
            }

            draw();
        } catch {
            // Skip malformed
        }
    };
}

// ── Persist Node Positions ──

const POSITIONS_KEY = 'pipeline-debugger-positions';

function saveNodePositions() {
    const positions: Record<string, { x: number; y: number }> = {};
    for (const node of nodes) {
        positions[node.id] = { x: node.position.x, y: node.position.y };
    }
    try {
        localStorage.setItem(POSITIONS_KEY, JSON.stringify(positions));
    } catch { /* storage full or unavailable */ }
}

function restoreNodePositions() {
    try {
        const raw = localStorage.getItem(POSITIONS_KEY);
        if (!raw) return;
        const positions = JSON.parse(raw) as Record<string, { x: number; y: number }>;
        for (const node of nodes) {
            if (positions[node.id]) {
                node.position.x = positions[node.id].x;
                node.position.y = positions[node.id].y;
            }
        }
    } catch { /* corrupted data, ignore */ }
}

// ── Live Log Panel ──

const liveLogEl = document.getElementById('live-log')!;
const liveLogBody = document.getElementById('live-log-body')!;
const logCountEl = document.getElementById('log-count')!;
const btnClearLog = document.getElementById('btn-clear-log')!;
const btnExpandLog = document.getElementById('btn-expand-log')!;
const liveLogToggle = document.getElementById('live-log-toggle')!;

let logLineCount = 0;
const MAX_LOG_LINES = 200;

const LOG_ICONS: Record<string, string> = {
    'wire:data': '🔌',
    'node:start': '▶',
    'node:done': '✅',
    'node:error': '❌',
    'node:output': '📤',
};

const LOG_CSS_CLASS: Record<string, string> = {
    'wire:data': 'wire',
    'node:start': 'start',
    'node:done': 'done',
    'node:error': 'error',
    'node:output': 'output',
};

function appendLogLine(event: PipelineEvent) {
    const wrapper = document.createElement('div');
    wrapper.className = 'log-entry';

    const line = document.createElement('div');
    line.className = `log-line ${LOG_CSS_CLASS[event.type] || ''} flash`;

    const time = new Date(event.timestamp).toLocaleTimeString('en-US', {
        hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
    });

    const icon = LOG_ICONS[event.type] || '•';
    let msg = '';

    if (event.type === 'wire:data') {
        const fromName = nodes.find(n => n.id === event.wireFrom)?.name || event.wireFrom || '';
        const toName = nodes.find(n => n.id === event.wireTo)?.name || event.wireTo || '';
        msg = `<span class="log-arrow">→</span> ${fromName} <span class="log-arrow">→</span> ${toName}`;
        if (event.output) {
            const keys = Object.keys(event.output);
            if (keys.length > 0) msg += ` <span class="log-duration">[${keys.slice(0, 3).join(', ')}]</span>`;
        }
    } else if (event.type === 'node:start') {
        msg = `Starting...`;
        if (event.shotIndex != null) msg += ` <span class="log-duration">[shot ${event.shotIndex}]</span>`;
    } else if (event.type === 'node:done') {
        msg = `Done`;
        if (event.durationMs != null) msg += ` <span class="log-duration">${event.durationMs}ms</span>`;
        if (event.estimatedCost != null) msg += ` <span class="log-duration">$${event.estimatedCost.toFixed(4)}</span>`;
        if (event.shotIndex != null) msg += ` <span class="log-duration">[shot ${event.shotIndex}]</span>`;
    } else if (event.type === 'node:error') {
        msg = `<span class="log-error">${escapeHtml(event.error || 'Error')}</span>`;
    } else if (event.type === 'node:output') {
        msg = `Output`;
        if (event.output) {
            const keys = Object.keys(event.output);
            msg += ` <span class="log-duration">[${keys.slice(0, 3).join(', ')}]</span>`;
        }
    }

    // Check if this event has expandable data
    const hasPrompt = !!event.promptSnapshot;
    const hasOutput = !!event.output;
    const hasInput = !!event.input;
    const hasDetails = hasPrompt || hasOutput || hasInput;

    if (hasDetails) {
        msg += ` <span class="log-expand-hint">▸</span>`;
    }

    line.innerHTML = [
        `<span class="log-time">${time}</span>`,
        `<span class="log-icon">${icon}</span>`,
        `<span class="log-node">${escapeHtml(event.nodeName || event.nodeId)}</span>`,
        `<span class="log-msg">${msg}</span>`,
    ].join('');

    wrapper.appendChild(line);

    // Build expandable detail pane
    if (hasDetails) {
        line.style.cursor = 'pointer';
        const detail = document.createElement('div');
        detail.className = 'log-detail hidden';

        let detailHtml = '';

        if (hasPrompt) {
            detailHtml += `<div class="log-detail-label">💬 Prompt</div>`;
            detailHtml += `<div class="log-detail-content">${escapeHtml(event.promptSnapshot!)}</div>`;
        }

        if (hasOutput) {
            // Show prompt field specially if it exists in output
            const out = event.output as Record<string, unknown>;
            if (out.prompt && typeof out.prompt === 'string') {
                detailHtml += `<div class="log-detail-label">💬 Compiled Prompt</div>`;
                detailHtml += `<div class="log-detail-content">${escapeHtml(out.prompt)}</div>`;
                // Show remaining fields
                const rest = { ...out };
                delete rest.prompt;
                if (Object.keys(rest).length > 0) {
                    detailHtml += `<div class="log-detail-label">📦 Data</div>`;
                    detailHtml += `<div class="log-detail-content">${escapeHtml(JSON.stringify(rest, null, 2))}</div>`;
                }
            } else {
                detailHtml += `<div class="log-detail-label">📤 Output</div>`;
                detailHtml += `<div class="log-detail-content">${escapeHtml(JSON.stringify(event.output, null, 2))}</div>`;
            }
        }

        if (hasInput) {
            detailHtml += `<div class="log-detail-label">📥 Input</div>`;
            detailHtml += `<div class="log-detail-content">${escapeHtml(JSON.stringify(event.input, null, 2))}</div>`;
        }

        detail.innerHTML = detailHtml;
        wrapper.appendChild(detail);

        // Toggle on click
        line.addEventListener('click', () => {
            detail.classList.toggle('hidden');
            const hint = line.querySelector('.log-expand-hint');
            if (hint) hint.textContent = detail.classList.contains('hidden') ? '▸' : '▾';
        });
    }

    liveLogBody.appendChild(wrapper);
    logLineCount++;

    // Cap max lines
    while (liveLogBody.children.length > MAX_LOG_LINES) {
        liveLogBody.removeChild(liveLogBody.firstChild!);
    }

    // Auto-scroll to bottom
    liveLogBody.scrollTop = liveLogBody.scrollHeight;

    // Update counter
    logCountEl.textContent = String(logLineCount);

    // Remove flash class after animation
    setTimeout(() => line.classList.remove('flash'), 600);
}

// Toggle collapse/expand
liveLogToggle.addEventListener('click', (e) => {
    // Don't toggle if clicking a button inside the header
    if ((e.target as HTMLElement).tagName === 'BUTTON') return;
    if (liveLogEl.classList.contains('collapsed')) {
        liveLogEl.classList.remove('collapsed');
        liveLogEl.style.height = (lastLogHeight || 200) + 'px';
    } else {
        liveLogEl.classList.add('collapsed');
    }
});

// Expand toggle button — just restores a tall default
btnExpandLog.addEventListener('click', () => {
    liveLogEl.classList.remove('collapsed');
    const current = liveLogEl.offsetHeight;
    if (current > 300) {
        liveLogEl.style.height = '200px';
        lastLogHeight = 200;
        btnExpandLog.textContent = '▴';
    } else {
        liveLogEl.style.height = '400px';
        lastLogHeight = 400;
        btnExpandLog.textContent = '▾';
    }
});

// Clear log
btnClearLog.addEventListener('click', () => {
    liveLogBody.innerHTML = '';
    logLineCount = 0;
    logCountEl.textContent = '0';
});

// ── Drag-to-resize ──

const logResizeHandle = document.getElementById('live-log-resize')!;
let isResizingLog = false;
let resizeStartY = 0;
let resizeStartHeight = 0;
let lastLogHeight = 200;

logResizeHandle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    isResizingLog = true;
    resizeStartY = e.clientY;
    resizeStartHeight = liveLogEl.offsetHeight;
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';
});

document.addEventListener('mousemove', (e) => {
    if (!isResizingLog) return;
    const delta = resizeStartY - e.clientY;
    const newHeight = Math.max(36, Math.min(window.innerHeight * 0.8, resizeStartHeight + delta));
    liveLogEl.style.height = newHeight + 'px';
    liveLogEl.classList.remove('collapsed');
});

document.addEventListener('mouseup', () => {
    if (!isResizingLog) return;
    isResizingLog = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    lastLogHeight = liveLogEl.offsetHeight;
    if (lastLogHeight <= 40) {
        liveLogEl.classList.add('collapsed');
    }
});

// ── Boot ──

resizeCanvas();
connectSSE();

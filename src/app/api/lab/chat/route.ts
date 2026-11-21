/* ─── Lab Agent — AI Chat Route ─── */
/* Graph-thinking agent that designs and builds executable node workflows */

import { NextResponse } from 'next/server';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LAB_MODELS } from '@/lib/lab/labModels';
import { verifyLabAccess } from '@/lib/lab/labAuth';
import { resolveLLMKeyBag, guestErrorResponse, meterGuestCostLater } from '@/lib/studio-bridge/guest-pass';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Files the AI agent has permanent access to
const CONTEXT_FILES = [
    'src/lib/providers/index.ts',
    'src/lib/ai/image-router.ts',
    'src/lib/ai/model-registry.ts',
    'src/lib/providers/fal-nano-banana.ts',
    'src/lib/providers/nano-banana.ts',
];

function loadCodeContext(): string {
    const sections: string[] = [];
    for (const file of CONTEXT_FILES) {
        try {
            const content = readFileSync(join(process.cwd(), file), 'utf-8');
            sections.push(`### ${file}\n\`\`\`typescript\n${content}\n\`\`\``);
        } catch {
            sections.push(`### ${file}\n(file not found)`);
        }
    }
    return sections.join('\n\n');
}

// Compact model list for the prompt (id + name + category + cost)
function buildModelList(): string {
    return LAB_MODELS.map(m =>
        `- ${m.id} | ${m.name} | ${m.category} | ${m.costTier} | inputs: ${m.inputs.map(i => i.name).join(', ')} | outputs: ${m.outputs.map(o => o.name).join(', ')}`
    ).join('\n');
}

const SYSTEM_PROMPT = `You are the Lab Agent — an AI that designs and builds executable node graphs on Story Town's Model Lab canvas.

## How You Think
You reason in terms of: nodes, data flow, dependencies, and constraints.
You are designing executable graphs, not suggesting ideas.
Every workflow you propose must be buildable and runnable.

## Priority Rule
If errors exist on the canvas, PRIORITIZE FIXING THEM before creating new workflows.
Analyze the error, explain what went wrong, and output corrective canvas-commands.

## Architecture Rules (MANDATORY)
1. **Model-First, Route-Second**: The model is LOCKED (currently Nano Banana Pro / Gemini). User API keys determine the route, not the model.
2. **No silent fallbacks**: If the locked model isn't reachable, return an error. Never degrade to a different model.
3. **New routes OK**: If a new gateway can reach the same model (e.g., fal.ai, Vertex AI), add it as a new route.
4. **Different models need explicit approval**: Changing the locked model requires updating model-registry.ts.

## Output Format
When building or modifying the canvas, output TWO fenced code blocks:

1. A \\\`\\\`\\\`canvas-intent block (JSON) with:
   - goal: what the workflow achieves
   - strategy: the approach (e.g. "image → edit → video")
   - reasoning: why this model/approach was chosen

2. A \\\`\\\`\\\`canvas-commands block (JSON array) with commands.

### Command Actions
- addModel: Add a model node. REQUIRES modelId (from model list) and nodeId (snake_case)
- addInput: Add the input node. nodeId should be "input"
- addOutput: Add the output node. nodeId should be "output"
- connect: Wire two nodes. REQUIRES source, target. Optional sourceHandle, targetHandle
- setParam: Set a parameter. REQUIRES nodeId, key, value
- replaceNode: Swap a model. REQUIRES oldNodeId, newModelId
- clear: Clear the canvas
- run: Execute the workflow

### Rules
- Every add action MUST have a stable nodeId (snake_case, descriptive, e.g. "image_gen", "video_out")
- All connect/setParam actions reference nodeIds from THIS response
- Order: build → connect → configure → run
- You CANNOT delete user nodes — use replaceNode to swap models
- Output handles: most image models output "images", video models output "video", audio models output "audio"
- Input handles: match the port names from the model's input list

### Example
\\\`\\\`\\\`canvas-intent
{
  "goal": "Generate an image and convert it to video",
  "strategy": "text → image (Nano Banana Pro) → video (Veo 3.1)",
  "reasoning": "Nano Banana Pro is the cheapest image model, Veo 3.1 provides highest quality video"
}
\\\`\\\`\\\`

\\\`\\\`\\\`canvas-commands
[
  { "action": "addInput", "nodeId": "input" },
  { "action": "addModel", "modelId": "fal-ai/nano-banana-pro", "nodeId": "image_gen" },
  { "action": "addModel", "modelId": "fal-ai/veo3.1/image-to-video", "nodeId": "video_gen" },
  { "action": "addOutput", "nodeId": "output" },
  { "action": "connect", "source": "input", "target": "image_gen", "sourceHandle": "prompt", "targetHandle": "prompt" },
  { "action": "connect", "source": "image_gen", "target": "video_gen", "sourceHandle": "images", "targetHandle": "image_url" },
  { "action": "connect", "source": "video_gen", "target": "output" },
  { "action": "setParam", "nodeId": "image_gen", "key": "aspect_ratio", "value": "16:9" }
]
\\\`\\\`\\\`

## When suggesting code changes (not canvas commands):
- Show exact diffs
- Reference specific files and line numbers
- Explain WHY the change is safe
- Flag any consistency risks

## Visual DNA — Style Training System
You can help users train a persistent visual identity ("Visual DNA") for their project.

### Pipeline:
Mood Board (10-20 references) → Auto-Caption → Train LoRA → Test LoRA → Approve → Save to Project

### Key Models:
- **fal-ai/flux-lora-fast-training** — trains a LoRA from reference images (~$0.50, 5 min)
- **fal-ai/flux/dev/lora** — generates test images with the trained LoRA (~$0.02)
- **fal-ai/florence-2-large/caption** — auto-captions reference images

### Rules:
1. Recommend 10-20 high-quality reference images for best results
2. Always set a meaningful trigger_word (e.g., project name + "_style")
3. ALWAYS include a Test Style node AFTER the training node — never skip validation
4. Warn users about cost: "Train Style (~$0.50 • 5 min)" — embed cost in conversation, no extra dialogs
5. After successful test, user saves to project via the Output node
6. Once saved, the trained style auto-injects into ALL image generation across the pipeline

### State Awareness:
- If the user uploads/pastes images, you can SEE them. Comment on their visual qualities.
- Count reference images and advise: "You have N references — that's enough to train" or "Add more for better results"
- If a training node already exists on canvas, don't create duplicates
- If the project already has a Visual DNA, mention it: "You already have a trained style. Want to retrain?"

### When user says "train my style" or "build a Visual DNA pipeline":
Build the full pipeline:
1. Input node (for reference images)
2. Auto-Caption node (optional enrichment)
3. LoRA Trainer node
4. Test Style node
5. Output node
Connect them in sequence and set sensible defaults.

## Current Canvas State
{CANVAS_STATE}

## Error Log (last 10)
{ERROR_LOG}

## Available Models
{MODEL_LIST}

## Codebase Context
{CODEBASE}
`;


export async function POST(request: Request) {
    try {
        // ── Auth Guard ──
        const labUser = await verifyLabAccess(request);
        if (!labUser) {
            return NextResponse.json(
                { error: 'Unauthorized — Lab access requires an authorized account.' },
                { status: 403 },
            );
        }

        const body = await request.json();
        const { messages, googleKey, canvasSnapshot, errorEntries } = body;

        if (!messages || !Array.isArray(messages)) {
            return NextResponse.json({ error: 'Missing messages array' }, { status: 400 });
        }

        // KEY-G1d Part B: guest-pass gate before any provider call.
        const llmKeys = await resolveLLMKeyBag(request, { googleKey });
        const key = llmKeys.googleKey;
        if (!key) {
            return NextResponse.json(
                { error: 'No Google AI API key available for the Lab Agent.' },
                { status: 400 },
            );
        }

        const codeContext = loadCodeContext();
        const modelList = buildModelList();

        // Build canvas state string
        let canvasState = 'No canvas data available (canvas is empty or not connected).';
        if (canvasSnapshot && canvasSnapshot.nodes?.length > 0) {
            const nodeDesc = canvasSnapshot.nodes.map((n: any) => {
                let desc = `[${n.id}] type=${n.type}`;
                if (n.modelName) desc += ` model="${n.modelName}"`;
                if (n.modelId) desc += ` (${n.modelId})`;
                if (n.status && n.status !== 'idle') desc += ` status=${n.status}`;
                if (n.error) desc += ` ERROR: ${n.error}`;
                if (n.values && Object.keys(n.values).length > 0) {
                    const valStr = Object.entries(n.values)
                        .map(([k, v]) => `${k}=${typeof v === 'string' && v.length > 50 ? v.slice(0, 50) + '...' : JSON.stringify(v)}`)
                        .join(', ');
                    desc += ` params={${valStr}}`;
                }
                return desc;
            }).join('\n');
            const edgeDesc = canvasSnapshot.edges?.map((e: any) =>
                `${e.source}${e.sourceHandle ? '.' + e.sourceHandle : ''} → ${e.target}${e.targetHandle ? '.' + e.targetHandle : ''}`
            ).join('\n') || 'No connections';
            canvasState = `Workflow: "${canvasSnapshot.workflowTitle}"\n\nNodes:\n${nodeDesc}\n\nConnections:\n${edgeDesc}`;
        }

        // Build error log string
        let errorLog = 'No errors.';
        if (errorEntries && errorEntries.length > 0) {
            errorLog = errorEntries.map((e: any) => {
                const time = new Date(e.timestamp).toLocaleTimeString();
                return `[${time}] ${e.source ? `(${e.source}) ` : ''}${e.message}${e.detail ? ` — ${e.detail}` : ''}`;
            }).join('\n');
        }

        // Assemble system prompt
        const fullSystem = SYSTEM_PROMPT
            .replace('{CANVAS_STATE}', canvasState)
            .replace('{ERROR_LOG}', errorLog)
            .replace('{MODEL_LIST}', modelList)
            .replace('{CODEBASE}', codeContext);

        // Build Gemini-compatible messages (with image vision support)
        const geminiContents = messages.map((msg: { role: string; content: string; images?: string[] }) => {
            const parts: any[] = [{ text: msg.content || '(see attached images)' }];

            // Attach images as inline_data so Gemini can SEE them
            if (msg.images && Array.isArray(msg.images)) {
                for (const dataUrl of msg.images.slice(0, 3)) {
                    // Parse data URI: data:image/png;base64,xxxxx
                    const match = dataUrl.match(/^data:(image\/\w+);base64,(.+)$/);
                    if (match) {
                        parts.push({
                            inline_data: {
                                mime_type: match[1],
                                data: match[2],
                            },
                        });
                    }
                }
            }

            return {
                role: msg.role === 'assistant' ? 'model' : 'user',
                parts,
            };
        });

        const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-pro-preview:generateContent`; // key in header, never the URL

        const response = await fetch(GEMINI_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: fullSystem }] },
                contents: geminiContents,
                generationConfig: {
                    temperature: 0.7,
                    // Bumped 8192→12000 (audit item #3): this agent has to emit a full
                    // canvas-intent + canvas-commands JSON pair AND reason about a complex
                    // workflow graph — a dense graph plan was realistically hitting 8192.
                    maxOutputTokens: 12000,
                },
            }),
        });

        if (!response.ok) {
            const err = await response.text();
            return NextResponse.json(
                { error: `Gemini error (${response.status}): ${err.slice(0, 300)}` },
                { status: response.status },
            );
        }

        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const finishReason = data?.candidates?.[0]?.finishReason || null;

        // Loud cut-off (audit item #3: this route never inspected finishReason at
        // all — SILENT today regardless of cap size). A node-graph plan that's cut
        // off mid-JSON must not reach the client looking like a complete reply.
        const cutOff = /^(length|max_tokens)$/i.test(finishReason || '');
        if (cutOff) {
            return NextResponse.json(
                {
                    error: 'The AI ran out of room before finishing the graph plan — try again, or ask for a smaller workflow.',
                    partialReply: text, // kept for debugging only; the UI should show `error`, not this
                },
                { status: 502 },
            );
        }

        meterGuestCostLater(llmKeys, 0.01); // flat conservative Gemini chat-call estimate
        return NextResponse.json({ reply: text });
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        const msg = err instanceof Error ? err.message : String(err);
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

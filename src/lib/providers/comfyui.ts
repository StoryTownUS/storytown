/* ─── Story Town — ComfyUI Provider ─── */
/* Communicates with a local or LAN ComfyUI instance via HTTP API */

import type { ImageGenConfig, GeneratedImage, VisualStyle } from '../imageTypes';
import { getComfyWorkflow, injectPromptIntoWorkflow } from '../comfyWorkflows';
import { comfyAuthHeaders, withComfyAccessTokenParam, assertComfyAuthorized } from '@/lib/studio-bridge/comfy-auth';

// ─── Types ───

export interface ComfyUIConfig {
    baseUrl: string;      // e.g. 'http://localhost:8188' or 'http://192.168.1.100:8188'
    workflow: string;     // workflow template name
    lora?: string;        // optional LoRA override
    token?: string;       // optional bearer token for a remote/public ComfyUI (t_e4209a44)
}

interface ComfyQueueResponse {
    prompt_id: string;
}

interface ComfyHistoryOutput {
    images?: { filename: string; subfolder: string; type: string }[];
}

interface ComfyHistoryEntry {
    outputs: Record<string, ComfyHistoryOutput>;
    status?: { completed?: boolean; status_str?: string };
}

// ─── Connection Check ───

/**
 * Ping the ComfyUI server to check if it's running.
 * Works over localhost or LAN.
 */
export async function checkComfyUIConnection(baseUrl: string, token?: string): Promise<{
    connected: boolean;
    error?: string;
    systemInfo?: Record<string, unknown>;
}> {
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3000);

        const res = await fetch(`${baseUrl}/system_stats`, {
            headers: comfyAuthHeaders(token),
            signal: controller.signal,
        });
        clearTimeout(timeout);

        if (!res.ok) {
            return { connected: false, error: `ComfyUI returned ${res.status}` };
        }

        const data = await res.json();
        return { connected: true, systemInfo: data };
    } catch (err) {
        return {
            connected: false,
            error: err instanceof Error ? err.message : 'Connection failed',
        };
    }
}

// ─── Image Generation ───

/**
 * Generate an image through ComfyUI's workflow API.
 * 
 * Flow:
 * 1. Load the locked workflow template
 * 2. Inject the shot description into the positive prompt node
 * 3. POST to /prompt to queue the generation
 * 4. Poll /history/{prompt_id} until complete
 * 5. Fetch the generated image from /view
 */
export async function generateImageComfyUI(
    shotPrompt: string,
    _visualStyle: VisualStyle,
    config: ImageGenConfig,
    comfyConfig: ComfyUIConfig,
): Promise<GeneratedImage> {
    const { baseUrl, workflow: workflowName, token } = comfyConfig;
    assertComfyAuthorized(baseUrl, token);

    // 1. Load and inject the workflow
    const workflowTemplate = getComfyWorkflow(workflowName);
    if (!workflowTemplate) {
        throw new Error(`ComfyUI workflow '${workflowName}' not found`);
    }

    const workflow = injectPromptIntoWorkflow(
        workflowTemplate,
        shotPrompt,
        config.size,
        config.negativePrompt,
        config.resolution, // 2K/4K → adds the local 4x upscale stage
    );

    // 2. Queue the prompt
    const queueRes = await fetch(`${baseUrl}/prompt`, {
        method: 'POST',
        headers: comfyAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prompt: workflow }),
    });

    if (!queueRes.ok) {
        const errText = await queueRes.text();
        throw new Error(`ComfyUI queue failed (${queueRes.status}): ${errText}`);
    }

    const { prompt_id } = (await queueRes.json()) as ComfyQueueResponse;

    // 3. Poll for completion
    const image = await pollForCompletion(baseUrl, prompt_id, token);

    return {
        url: image.url,
        provider: 'comfyui',
        model: workflowName,
        promptUsed: shotPrompt,
        timestamp: Date.now(),
    };
}

// ─── Polling ───

const POLL_INTERVAL_MS = 2000;
// Local queue semantics: one GPU runs jobs serially, and a video job ahead of
// us can hold the queue for minutes. Unlike cloud, waiting is free — so wait.
// ponytail: flat 15-min cap; queue-position-aware progress if it ever matters.
const MAX_POLL_ATTEMPTS = 450; // 15 minutes max (2s interval)

/**
 * Single-shot history check — one GET /history/{prompt_id}.
 * Shared by the legacy poll loop below AND the Studio Bridge manifest's
 * asyncLifecycle.poll (Directive #68 — reuse, don't rebuild).
 *
 * Poll law (#67v2): every terminal state ends the loop —
 * - error status in history → throw (terminal)
 * - completed with no image output → throw (terminal)
 * - image output found → done
 * - HTTP failure / entry not yet present → not done (caller's wall-clock ceiling caps retries)
 */
export async function checkComfyHistoryOnce(
    baseUrl: string,
    promptId: string,
    token?: string,
): Promise<{ done: boolean; url?: string }> {
    const res = await fetch(`${baseUrl}/history/${promptId}`, { headers: comfyAuthHeaders(token) });
    if (!res.ok) return { done: false };

    const history = (await res.json()) as Record<string, ComfyHistoryEntry>;
    const entry = history[promptId];
    if (!entry) return { done: false };

    if (entry.status?.status_str === 'error') {
        throw new Error(`ComfyUI job ${promptId} failed (status: error). Check the ComfyUI console for the failing node.`);
    }

    // Find the output node with images
    for (const nodeOutput of Object.values(entry.outputs)) {
        if (nodeOutput.images && nodeOutput.images.length > 0) {
            const img = nodeOutput.images[0];
            const imageUrl = withComfyAccessTokenParam(
                `${baseUrl}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder)}&type=${encodeURIComponent(img.type)}`,
                token,
            );
            return { done: true, url: imageUrl };
        }
    }

    if (entry.status?.completed) {
        throw new Error(`ComfyUI job ${promptId} completed but produced no image output.`);
    }
    return { done: false };
}

async function pollForCompletion(
    baseUrl: string,
    promptId: string,
    token?: string,
): Promise<{ url: string }> {
    for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
        await sleep(POLL_INTERVAL_MS);
        const check = await checkComfyHistoryOnce(baseUrl, promptId, token);
        if (check.done && check.url) return { url: check.url };
    }

    throw new Error(`ComfyUI generation timed out after ${MAX_POLL_ATTEMPTS * POLL_INTERVAL_MS / 1000}s`);
}

// ─── Utility ───

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ═══════════════════════════════════════════════════════════════
   t_07f05153 JOB 1 — input injection for one IMAGE recipe + one VIDEO recipe.
   Proves submitWorkflowGraph (comfyui-run.ts) fills a recipe's declared
   role-keyed inputs from the values the bridge's buildRecipeInputs() would
   hand it, uploads image/video fields via /upload/image, and POSTs the
   filled graph to /prompt — the same path comfyui.ts's asyncLifecycle.submit
   drives in production.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { WorkflowManifest } from '@/lib/ai/comfyui-loader';
import { submitWorkflowGraph } from '@/lib/ai/comfyui-run';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

beforeEach(() => {
    mockFetch.mockReset();
});

// Every submitWorkflowGraph call starts with comfy-serial's waitForIdle, which
// GETs /queue — respond empty so the submit proceeds immediately.
function queueEmptyOnce() {
    mockFetch.mockImplementationOnce(async (url: string) => {
        expect(url).toBe('http://box:8188/queue');
        return { ok: true, json: async () => ({ queue_running: [], queue_pending: [] }) };
    });
}

describe('submitWorkflowGraph — image recipe input injection', () => {
    const imageRecipe: WorkflowManifest = {
        id: 'fixture-t2i-v1',
        capability: 'text-to-image',
        title: 'Fixture T2I',
        workflowFile: 'fixture-t2i/workflow.json',
        description: '',
        version: '1.0.0',
        inputs: [
            { nodeId: '27', fieldName: 'text', role: 'prompt', type: 'text', description: 'Prompt', required: true },
            { nodeId: '13', fieldName: 'width', role: 'width', type: 'number', description: 'Width', required: false },
            { nodeId: '13', fieldName: 'height', role: 'height', type: 'number', description: 'Height', required: false },
        ],
        outputs: [{ nodeId: '9', type: 'image', description: 'Output' }],
    };
    const graph = {
        '27': { class_type: 'CLIPTextEncode', inputs: { text: '' } },
        '13': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024 } },
        '9': { class_type: 'SaveImage', inputs: {} },
    };

    it('fills role-keyed text + number inputs and submits to /prompt', async () => {
        queueEmptyOnce();
        mockFetch.mockImplementationOnce(async (url: string, init: RequestInit) => {
            expect(url).toBe('http://box:8188/prompt');
            const body = JSON.parse(init.body as string);
            expect(body.prompt['27'].inputs.text).toBe('a lighthouse at dusk');
            expect(body.prompt['13'].inputs.width).toBe(1344);
            expect(body.prompt['13'].inputs.height).toBe(768);
            return { ok: true, json: async () => ({ prompt_id: 'job-img-1' }) };
        });

        const { promptId } = await submitWorkflowGraph(
            'http://box:8188',
            imageRecipe,
            JSON.parse(JSON.stringify(graph)),
            { prompt: 'a lighthouse at dusk', width: 1344, height: 768 },
        );
        expect(promptId).toBe('job-img-1');
        expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('throws loudly when a required input is missing', async () => {
        await expect(
            submitWorkflowGraph('http://box:8188', imageRecipe, JSON.parse(JSON.stringify(graph)), {}),
        ).rejects.toThrow(/Missing required input: text/);
    });
});

describe('submitWorkflowGraph — video recipe input injection (image upload + motion prompt)', () => {
    const videoRecipe: WorkflowManifest = {
        id: 'fixture-i2v-v1',
        capability: 'image-to-video',
        title: 'Fixture I2V',
        workflowFile: 'fixture-i2v/workflow.json',
        description: '',
        version: '1.0.0',
        inputs: [
            { nodeId: '2004', fieldName: 'image', role: 'source_image', type: 'image', description: 'Source image', required: true },
            { nodeId: '5508', fieldName: 'value', role: 'motion_prompt', type: 'text', description: 'Motion prompt', required: true },
            { nodeId: '5512', fieldName: 'value', role: 'duration', type: 'number', description: 'Duration', required: false },
        ],
        outputs: [{ nodeId: '4852', type: 'video', description: 'Output' }],
    };
    const graph = {
        '2004': { class_type: 'LoadImage', inputs: { image: 'placeholder.png' } },
        '5508': { class_type: 'PrimitiveString', inputs: { value: '' } },
        '5512': { class_type: 'PrimitiveInt', inputs: { value: 5 } },
        '4852': { class_type: 'SaveVideo', inputs: {} },
    };

    it('uploads the source image via /upload/image and fills motion_prompt + duration', async () => {
        // Order of real fetch calls inside submitWorkflowGraph: input injection (image
        // upload) happens BEFORE the submitSerial-gated /prompt POST, so /queue is
        // checked only right before /prompt — not first.
        // uploadToComfyUI: asBlob() fetches the data: URI first...
        mockFetch.mockImplementationOnce(async (url: string) => {
            expect(url).toBe('data:image/png;base64,AAAA');
            return { blob: async () => new Blob(['x'], { type: 'image/png' }) };
        });
        // ...then POSTs /upload/image with the blob.
        mockFetch.mockImplementationOnce(async (url: string) => {
            expect(url).toBe('http://box:8188/upload/image');
            return { ok: true, json: async () => ({ name: 'storytown_source_image_1.png' }) };
        });
        queueEmptyOnce();
        // finally /prompt with the filled graph.
        mockFetch.mockImplementationOnce(async (url: string, init: RequestInit) => {
            expect(url).toBe('http://box:8188/prompt');
            const body = JSON.parse(init.body as string);
            expect(body.prompt['2004'].inputs.image).toBe('storytown_source_image_1.png');
            expect(body.prompt['5508'].inputs.value).toBe('she turns to camera');
            expect(body.prompt['5512'].inputs.value).toBe(8);
            return { ok: true, json: async () => ({ prompt_id: 'job-vid-1' }) };
        });

        const { promptId } = await submitWorkflowGraph(
            'http://box:8188',
            videoRecipe,
            JSON.parse(JSON.stringify(graph)),
            {
                source_image: 'data:image/png;base64,AAAA',
                motion_prompt: 'she turns to camera',
                duration: 8,
            },
        );
        expect(promptId).toBe('job-vid-1');
        expect(mockFetch).toHaveBeenCalledTimes(4);
    });
});

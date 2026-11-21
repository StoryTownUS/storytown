/**
 * object-select.ts — Job 43: Object selection (click an object → it becomes the selection), pure parts.
 *
 * Model: Meta SAM 2.1 Hiera Base+ (`facebook/sam2.1-hiera-base-plus`, Apache-2.0), ONNX export
 * `onnx-community/sam2.1-hiera-base-plus-ONNX` pinned at OBJECT_MODEL.revision. Runs in a Web Worker through
 * @huggingface/transformers (src/services/object-select/worker.ts); the picture never leaves the browser.
 * Files are served from OUR origin (`/local-ai/models/…`, filled by scripts/local-ai/fetch-browser-models.mjs) or
 * our own storage (NEXT_PUBLIC_LOCAL_AI_MODELS_URL); never from Hugging Face at runtime.
 */

/** One hosted file: path inside the model folder + exact byte size (checked by the fetch script). */
export interface HostedFile { path: string; bytes: number; sha256: string }

export const OBJECT_MODEL = {
    id: 'onnx-community/sam2.1-hiera-base-plus-ONNX',
    name: 'SAM 2.1 Hiera Base+',
    upstream: 'facebook/sam2.1-hiera-base-plus',
    revision: 'bab18593f44e652f04cf18b60b3690f60e8996b0',
    licence: 'Apache-2.0',
    /** Shared by both variants. */
    common: [
        { path: 'config.json', bytes: 5824, sha256: 'e0439e0df79bbdf3d643a1963230488f35da26fdc09694e62dae9c29ed24336a' },
        { path: 'preprocessor_config.json', bytes: 749, sha256: '240c886b428d36b63bbb51b0c17ad4d2668d83ba851a04f09880a2b93f0b7349' },
        { path: 'processor_config.json', bytes: 932, sha256: '17756f63e17f4e6a8af56dc28dabbddfa23401384b5b2e56367dc1c468db57a5' },
        { path: 'onnx/prompt_encoder_mask_decoder.onnx', bytes: 213114, sha256: 'f39eeec20243ed1c8f2cd013812e77813d937ddbc800fa4bc703761adc7e63cd' },
        { path: 'onnx/prompt_encoder_mask_decoder.onnx_data', bytes: 20958208, sha256: '445cd3f72a218815db10e336f4f1c46a6eb2713a0160a85af5365134607f32a7' },
    ] as HostedFile[],
    /** WebGPU: half-precision image encoder. */
    webgpu: [
        { path: 'onnx/vision_encoder_fp16.onnx', bytes: 643078, sha256: 'cb9324a431bfb78c70e4ead1ffb80766e236b50decd55c236c8eada4f0afde96' },
        { path: 'onnx/vision_encoder_fp16.onnx_data', bytes: 152780640, sha256: '78be422d399181ce3af00130409ebe32eb5b95825e7fe290440fbfaac70b99b4' },
    ] as HostedFile[],
    /** No WebGPU (CPU / WASM): 8-bit image encoder — same masks on our test shots, smaller and faster on CPU. */
    wasm: [
        { path: 'onnx/vision_encoder_quantized.onnx', bytes: 861193, sha256: 'dadc94ee17c53bd55d98d15836cdd7d9d7eb80162d4b8bbcbd10e1a5dfeff50e' },
        { path: 'onnx/vision_encoder_quantized.onnx_data', bytes: 98862416, sha256: 'ecef22cbdb519a7e153b7e4ddec37e64404229d38f5190bf76db20775c003a79' },
    ] as HostedFile[],
} as const;

export type ObjectDevice = 'webgpu' | 'wasm';

/** Every file one device downloads (config + decoder + its encoder). */
export const objectModelFiles = (device: ObjectDevice): HostedFile[] =>
    [...OBJECT_MODEL.common, ...(device === 'webgpu' ? OBJECT_MODEL.webgpu : OBJECT_MODEL.wasm)];
/** Total download in bytes for one device (the number the progress line counts toward). */
export const objectModelBytes = (device: ObjectDevice): number => objectModelFiles(device).reduce((s, f) => s + f.bytes, 0);

/** The encoder / decoder precisions transformers.js loads for each device. */
export const objectModelDtype = (device: ObjectDevice) => ({
    vision_encoder: device === 'webgpu' ? 'fp16' : 'q8',
    prompt_encoder_mask_decoder: 'fp32',
} as const);

/**
 * Where our model files live: NEXT_PUBLIC_LOCAL_AI_MODELS_URL (our storage) or `/local-ai/models/` on our own site.
 * Always ends with `/`. A third-party host (Hugging Face) is refused loudly — the job says we host it ourselves.
 */
export function objectModelBase(envUrl: string | undefined, origin: string): string {
    const raw = (envUrl ?? '').trim() || '/local-ai/models/';
    const abs = new URL(raw, origin).toString();
    if (/(^|\.)huggingface\.co$|(^|\.)hf\.co$/i.test(new URL(abs).hostname)) {
        throw new Error('Object selection: the model must be hosted on our own storage, not huggingface.co.');
    }
    return abs.endsWith('/') ? abs : `${abs}/`;
}
/** onnxruntime-web's .wasm files sit next to the models (`/local-ai/ort/`), also on our host. */
export const ortWasmBase = (modelBase: string): string => new URL('../ort/', modelBase).toString();

/** Per-file byte progress → one whole percent of the expected total (never 100 until everything is in). */
export function loadPercent(loaded: Map<string, number>, total: number): number {
    let sum = 0;
    for (const v of loaded.values()) sum += Number.isFinite(v) ? v : 0;
    if (total <= 0) return 0;
    return Math.max(0, Math.min(99, Math.floor((100 * sum) / total)));
}
/** The plain progress line under the tool. */
export const readyLine = (pct: number) => `Getting object selection ready… ${Math.max(0, Math.min(100, Math.round(pct)))}%`;

/** SAM 2 reads the picture squashed to 1024×1024 — doc px → model px (x and y scale apart). */
export const SAM_SIZE = 1024;
export function toModelPoint(p: { x: number; y: number }, w: number, h: number): [number, number] {
    return [(p.x * SAM_SIZE) / w, (p.y * SAM_SIZE) / h];
}
/** A drag rectangle (any two corners, doc px) → model [x0, y0, x1, y1]. */
export function toModelBox(a: { x: number; y: number }, b: { x: number; y: number }, w: number, h: number): [number, number, number, number] {
    const [x0, y0] = toModelPoint({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, w, h);
    const [x1, y1] = toModelPoint({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }, w, h);
    return [x0, y0, x1, y1];
}

/**
 * Which of SAM's three masks to keep. A CLICK takes mask 0 — SAM's "whole object" granularity (on the Maya Test
 * shots it is the whole person / whole stool, where the best-scoring mask was only the coat / the seat top) — unless
 * it is empty, then the best score. A BOX (drag) takes the best score: the box already says how big the thing is.
 */
export function pickObjectMask(kind: 'click' | 'box', scores: ArrayLike<number>, areas: ArrayLike<number>): number {
    let best = 0;
    for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
    if (kind === 'box') return best;
    return areas[0] > 0 ? 0 : best;
}

/**
 * SAM's low-res mask logits (mw×mh, the squashed 1024² frame) → a doc-size 0/255 mask: bilinear like
 * `post_process_masks` (half-pixel centres), threshold at 0. Matches the library to ≤0.012% of pixels on 2752×1536.
 */
export function upsampleMask(logits: ArrayLike<number>, mw: number, mh: number, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
    if (logits.length < mw * mh) throw new Error(`Object selection: mask is ${logits.length} values, expected ${mw}×${mh}.`);
    const out = new Uint8ClampedArray(w * h);
    const sx = mw / w, sy = mh / h;
    const xs0 = new Int32Array(w), xs1 = new Int32Array(w), tx = new Float32Array(w);
    for (let x = 0; x < w; x++) {
        const fx = Math.min(mw - 1, Math.max(0, (x + 0.5) * sx - 0.5));
        xs0[x] = Math.floor(fx); xs1[x] = Math.min(mw - 1, xs0[x] + 1); tx[x] = fx - xs0[x];
    }
    for (let y = 0; y < h; y++) {
        const fy = Math.min(mh - 1, Math.max(0, (y + 0.5) * sy - 0.5));
        const y0 = Math.floor(fy), y1 = Math.min(mh - 1, y0 + 1), ty = fy - y0;
        const r0 = y0 * mw, r1 = y1 * mw, row = y * w;
        for (let x = 0; x < w; x++) {
            const a = logits[r0 + xs0[x]] * (1 - tx[x]) + logits[r0 + xs1[x]] * tx[x];
            const b = logits[r1 + xs0[x]] * (1 - tx[x]) + logits[r1 + xs1[x]] * tx[x];
            if (a * (1 - ty) + b * ty > 0) out[row + x] = 255;
        }
    }
    return out;
}

/** Share of positive logits per mask plane — tells an empty mask apart. */
export function maskAreas(logits: ArrayLike<number>, planes: number, plane: number): number[] {
    const out: number[] = [];
    for (let k = 0; k < planes; k++) {
        let c = 0;
        for (let i = k * plane, e = i + plane; i < e; i++) if (logits[i] > 0) c++;
        out.push(c / plane);
    }
    return out;
}

/** A cheap fingerprint of a picture (size + 4096 sampled pixels) so the worker re-reads only a changed picture. */
export function pictureKey(data: ArrayLike<number>, w: number, h: number): string {
    let a = 2166136261 >>> 0;
    const n = w * h, step = Math.max(1, Math.floor(n / 4096));
    for (let i = 0; i < n; i += step) {
        const p = i * 4;
        a = Math.imul(a ^ data[p], 16777619) >>> 0;
        a = Math.imul(a ^ data[p + 1], 16777619) >>> 0;
        a = Math.imul(a ^ data[p + 2], 16777619) >>> 0;
    }
    return `${w}x${h}:${a.toString(16)}`;
}

/** A drag shorter than this (screen px) is a click, not a box. */
export const OBJECT_DRAG_PX = 5;

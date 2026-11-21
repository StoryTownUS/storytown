/**
 * Free Cut out worker (Job 45) — BiRefNet lite (MIT) in the browser via onnxruntime-web, off the main thread.
 * The picture never leaves the browser. The model + onnxruntime .wasm come from OUR host only (`base` / `ortBase`).
 * The model file is kept in the browser Cache API after the first download → instant + offline after.
 * A missing / wrong file is a loud error (size is checked against CUTOUT_MODEL), never a silent third-party fetch.
 *
 * Graphics card (WebGPU) only: at its fixed 1024² size the model needs ~7 GB while it runs, more than the CPU path
 * (WebAssembly, 4 GB max) can ever hold — measured, not guessed. No WebGPU = a loud error that says to use the paid engine.
 */
import * as ort from "onnxruntime-web"; // same build as Remove (types: src/types/onnxruntime-web.d.ts)
import { CUTOUT_MODEL, CUTOUT_SIZE, freeCutOutMask } from "@/lib/cut-out-free";

export type CutOutWorkerIn =
	| { type: "init"; base: string; ortBase: string }
	| { type: "cut"; id: number; w: number; h: number; rgba: Uint8ClampedArray };

export type CutOutWorkerOut =
	| { type: "progress"; pct: number }
	| { type: "ready" }
	| { type: "init-error"; error: string }
	| { type: "mask"; id: number; mask: Uint8ClampedArray<ArrayBuffer>; ms: number }
	| { type: "cut-error"; id: number; error: string };

/** Our own cache (Cache API) — survives reloads, works offline. Name carries the pinned revision. */
const CACHE = `story-town-local-ai:${CUTOUT_MODEL.id}@${CUTOUT_MODEL.revision.slice(0, 8)}`;
const S = CUTOUT_SIZE;

let session: ort.InferenceSession | null = null;

const post = (m: CutOutWorkerOut, transfer?: Transferable[]) =>
	(self as unknown as Worker).postMessage(m, transfer ?? []);
const msg = (e: unknown) => (e instanceof Error ? e.message : typeof e === "number" ? `engine error ${e} (out of memory?)` : String(e));

type Gpu = { requestAdapter: () => Promise<{ features: { has: (f: string) => boolean } } | null> };
/** null = fine; else the plain reason this browser can't run the free Cut out. */
async function gpuProblem(): Promise<string | null> {
	const gpu = (navigator as unknown as { gpu?: Gpu }).gpu;
	if (!gpu) return "this browser has no WebGPU (graphics card access)";
	let adapter: Awaited<ReturnType<Gpu["requestAdapter"]>> = null;
	try { adapter = await gpu.requestAdapter(); } catch { /* below */ }
	if (!adapter) return "WebGPU found no graphics card";
	if (!adapter.features.has("shader-f16")) return "this graphics card / browser has no half-precision (shader-f16) support";
	return null;
}

/** The model file: from the browser cache if we have it, else from our host with byte progress (then cached). */
async function fetchModel(base: string): Promise<Uint8Array> {
	const f = CUTOUT_MODEL.files[0];
	const url = `${base}${CUTOUT_MODEL.id}/${f.path}`;
	const cache = typeof caches !== "undefined" ? await caches.open(CACHE).catch(() => null) : null;
	const hit = await cache?.match(url);
	if (hit) {
		const buf = new Uint8Array(await hit.arrayBuffer());
		if (buf.byteLength === f.bytes) { post({ type: "progress", pct: 99 }); return buf; }
		await cache?.delete(url); // a broken copy — fetch again
	}
	const res = await fetch(url);
	if (!res.ok || !res.body) throw new Error(`${url} → HTTP ${res.status}. Is the model on our storage? (npm run models:fetch)`);
	const buf = new Uint8Array(f.bytes);
	const reader = res.body.getReader();
	let got = 0, last = -1;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (got + value.byteLength > f.bytes) throw new Error(`${f.path} is bigger than expected (${f.bytes} B) — wrong file on our storage.`);
		buf.set(value, got);
		got += value.byteLength;
		const pct = Math.min(99, Math.floor((100 * got) / f.bytes));
		if (pct !== last) { last = pct; post({ type: "progress", pct }); }
	}
	if (got !== f.bytes) throw new Error(`${f.path}: got ${got} B, expected ${f.bytes} B — wrong or cut-off file on our storage.`);
	await cache?.put(url, new Response(buf, { headers: { "content-type": "application/octet-stream" } })).catch(err => {
		console.warn("[cut out] could not keep the model in the browser cache:", msg(err)); // still works this session
	});
	return buf;
}

async function segment(input: Float32Array): Promise<Float32Array> {
	const o = await session!.run({ [session!.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, S, S]) });
	const t = o[session!.outputNames[0]] as ort.Tensor;
	return (await t.getData()) as Float32Array;
}

async function init(base: string, ortBase: string) {
	try {
		const problem = await gpuProblem();
		if (problem) throw new Error(`Free cut out needs the graphics card path, but ${problem}. Use Chrome or Edge with hardware acceleration on, or pick the paid engine.`);
		ort.env.wasm.wasmPaths = ortBase; // our host only — never a CDN
		ort.env.wasm.numThreads = (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
		const bytes = await fetchModel(base);
		session = await ort.InferenceSession.create(bytes, { executionProviders: ["webgpu"], graphOptimizationLevel: "all" });
		if (session.inputNames.length !== 1) throw new Error(`the model has inputs ${session.inputNames.join(", ")}, expected one picture.`);
		// One blank run proves the graphics card path really works on this machine before we trust it.
		await segment(new Float32Array(3 * S * S));
		post({ type: "ready" });
	} catch (e) {
		session = null;
		post({ type: "init-error", error: msg(e) });
	}
}

async function cut(m: Extract<CutOutWorkerIn, { type: "cut" }>) {
	try {
		if (!session) throw new Error("Cut out is not loaded.");
		const t = performance.now();
		const mask = await freeCutOutMask(m.rgba, m.w, m.h, segment);
		post({ type: "mask", id: m.id, mask, ms: Math.round(performance.now() - t) }, [mask.buffer]);
	} catch (e) {
		post({ type: "cut-error", id: m.id, error: msg(e) });
	}
}

// One at a time (one model, one session).
let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<CutOutWorkerIn>) => {
	const m = e.data;
	if (m.type === "init") queue = queue.then(() => init(m.base, m.ortBase));
	else if (m.type === "cut") queue = queue.then(() => cut(m));
};

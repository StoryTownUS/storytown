/**
 * Depth worker (Job 46) — Depth Anything V2 SMALL (Apache-2.0) in the browser via onnxruntime-web, off the main thread.
 * The picture never leaves the browser. The model + onnxruntime .wasm come from OUR host only (`base` / `ortBase`).
 * The model file is kept in the browser Cache API after the first download → instant + offline after.
 * A missing / wrong file is a loud error (size is checked against DEPTH_MODEL), never a silent third-party fetch.
 * Also runs the Depth blur maths here (a few seconds on a big picture — never on the main thread).
 */
import * as ort from "onnxruntime-web"; // default build: WebGPU + WASM; types: src/types/onnxruntime-web.d.ts
import { DEPTH_MODEL, depthBlur, depthInput, depthToMap, type DepthBlurOpts } from "@/lib/depth";

export type DepthWorkerIn =
	| { type: "init"; base: string; ortBase: string }
	| { type: "depth"; id: number; w: number; h: number; rgba: Uint8ClampedArray }
	| { type: "blur"; id: number; w: number; h: number; rgba: Uint8ClampedArray; depth: Uint8ClampedArray; focus: { x: number; y: number }; opts: DepthBlurOpts };

export type DepthDevice = "webgpu" | "wasm";

export type DepthWorkerOut =
	| { type: "progress"; pct: number }
	| { type: "ready"; device: DepthDevice; note?: string }
	| { type: "init-error"; error: string }
	| { type: "depth"; id: number; depth: Uint8ClampedArray<ArrayBuffer>; ms: number }
	| { type: "blurred"; id: number; rgba: Uint8ClampedArray<ArrayBuffer>; ms: number }
	| { type: "run-error"; id: number; error: string };

/** Our own cache (Cache API) — survives reloads, works offline. Name carries the pinned revision. */
const CACHE = `story-town-local-ai:${DEPTH_MODEL.id}@${DEPTH_MODEL.revision.slice(0, 8)}`;

let session: ort.InferenceSession | null = null;
let device: DepthDevice = "wasm";

const post = (m: DepthWorkerOut, transfer?: Transferable[]) => (self as unknown as Worker).postMessage(m, transfer ?? []);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function hasWebGpu(): Promise<boolean> {
	const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
	if (!gpu) return false;
	try { return !!(await gpu.requestAdapter()); } catch { return false; }
}

/** The model file: from the browser cache if we have it, else from our host with byte progress (then cached). */
async function fetchModel(base: string): Promise<Uint8Array> {
	const f = DEPTH_MODEL.files[0];
	const url = `${base}${DEPTH_MODEL.id}/${f.path}`;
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
		console.warn("[depth] could not keep the model in the browser cache:", msg(err)); // still works this session
	});
	return buf;
}

async function infer(data: Float32Array, tw: number, th: number): Promise<Float32Array> {
	const s = session!;
	const o = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", data, [1, 3, th, tw]) });
	const out = o[s.outputNames[0]] as ort.Tensor;
	return (await out.getData()) as Float32Array;
}

async function init(base: string, ortBase: string) {
	try {
		ort.env.wasm.wasmPaths = ortBase; // our host only — never a CDN
		ort.env.wasm.numThreads = (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
		const bytes = await fetchModel(base);
		let note: string | undefined;
		if (await hasWebGpu()) {
			try {
				session = await ort.InferenceSession.create(bytes, { executionProviders: ["webgpu", "wasm"], graphOptimizationLevel: "all" });
				device = "webgpu";
				// One small run proves the GPU path really works on this machine before we trust it.
				await infer(new Float32Array(3 * 14 * 14 * 4), 28, 28);
			} catch (err) {
				console.warn("[depth] WebGPU did not work, using the CPU:", msg(err));
				session = null;
				note = "Running on the CPU (the graphics card path did not start) — a depth map takes a few seconds.";
			}
		}
		if (!session) {
			session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
			device = "wasm";
		}
		post({ type: "ready", device, note });
	} catch (e) {
		session = null;
		post({ type: "init-error", error: msg(e) });
	}
}

async function run(m: Extract<DepthWorkerIn, { type: "depth" | "blur" }>) {
	try {
		const t = performance.now();
		if (m.type === "depth") {
			if (!session) throw new Error("Depth is not loaded.");
			const { data, tw, th } = depthInput(m.rgba, m.w, m.h);
			const pred = await infer(data, tw, th);
			const depth = depthToMap(pred, tw, th, m.w, m.h);
			post({ type: "depth", id: m.id, depth, ms: Math.round(performance.now() - t) }, [depth.buffer]);
		} else {
			const rgba = depthBlur(m.rgba, m.w, m.h, m.depth, m.focus, m.opts);
			post({ type: "blurred", id: m.id, rgba, ms: Math.round(performance.now() - t) }, [rgba.buffer]);
		}
	} catch (e) {
		post({ type: "run-error", id: m.id, error: msg(e) });
	}
}

// One job at a time (one model, one session; the blur needs a lot of memory).
let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<DepthWorkerIn>) => {
	const m = e.data;
	if (m.type === "init") queue = queue.then(() => init(m.base, m.ortBase));
	else queue = queue.then(() => run(m));
};

/**
 * Remove worker (Job 44) — LaMa (big-lama, Apache-2.0) in the browser via onnxruntime-web, off the main thread.
 * The picture never leaves the browser. The model + onnxruntime .wasm come from OUR host only (`base` / `ortBase`).
 * The model file is kept in the browser Cache API after the first download → instant + offline after.
 * A missing / wrong file is a loud error (size is checked against REMOVE_MODEL), never a silent third-party fetch.
 */
import * as ort from "onnxruntime-web"; // the default build has WebGPU + WASM (same .jsep.wasm as transformers.js); types: src/types/onnxruntime-web.d.ts
import { LAMA_SIZE, REMOVE_MODEL, removeFill } from "@/lib/remove-fill";

export type RemoveWorkerIn =
	| { type: "init"; base: string; ortBase: string }
	| { type: "fill"; id: number; w: number; h: number; rgba: Uint8ClampedArray; hole: Uint8ClampedArray; hardness: number };

export type RemoveDevice = "webgpu" | "wasm";

export type RemoveWorkerOut =
	| { type: "progress"; pct: number }
	| { type: "ready"; device: RemoveDevice; note?: string }
	| { type: "init-error"; error: string }
	| { type: "patch"; id: number; x: number; y: number; w: number; h: number; rgba: Uint8ClampedArray<ArrayBuffer>; ms: number }
	| { type: "empty"; id: number }
	| { type: "fill-error"; id: number; error: string };

/** Our own cache (Cache API) — survives reloads, works offline. Name carries the pinned revision. */
const CACHE = `story-town-local-ai:${REMOVE_MODEL.id}@${REMOVE_MODEL.revision.slice(0, 8)}`;

let session: ort.InferenceSession | null = null;
let device: RemoveDevice = "wasm";
let modelBytes: Uint8Array | null = null;

const post = (m: RemoveWorkerOut, transfer?: Transferable[]) =>
	(self as unknown as Worker).postMessage(m, transfer ?? []);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function hasWebGpu(): Promise<boolean> {
	const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
	if (!gpu) return false;
	try { return !!(await gpu.requestAdapter()); } catch { return false; }
}

/** The model file: from the browser cache if we have it, else from our host with byte progress (then cached). */
async function fetchModel(base: string): Promise<Uint8Array> {
	const f = REMOVE_MODEL.files[0];
	const url = `${base}${REMOVE_MODEL.id}/${f.path}`;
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
		console.warn("[remove] could not keep the model in the browser cache:", msg(err)); // still works this session
	});
	return buf;
}

async function makeSession(dev: RemoveDevice): Promise<ort.InferenceSession> {
	return ort.InferenceSession.create(modelBytes!, {
		executionProviders: dev === "webgpu" ? ["webgpu", "wasm"] : ["wasm"],
		graphOptimizationLevel: "all",
	});
}

const S = LAMA_SIZE;
async function infer(image: Float32Array, mask: Float32Array): Promise<ArrayLike<number>> {
	const o = await session!.run({
		[session!.inputNames[0]]: new ort.Tensor("float32", image, [1, 3, S, S]),
		[session!.inputNames[1]]: new ort.Tensor("float32", mask, [1, 1, S, S]),
	});
	return (o[session!.outputNames[0]] as ort.Tensor).getData() as Promise<Float32Array>;
}

async function init(base: string, ortBase: string) {
	try {
		ort.env.wasm.wasmPaths = ortBase; // our host only — never a CDN
		ort.env.wasm.numThreads = (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
		modelBytes = await fetchModel(base);
		let note: string | undefined;
		if (await hasWebGpu()) {
			try {
				session = await makeSession("webgpu");
				device = "webgpu";
				// One tiny run proves the GPU path really works on this machine before we trust it.
				await infer(new Float32Array(3 * S * S), new Float32Array(S * S));
			} catch (err) {
				console.warn("[remove] WebGPU did not work, using the CPU:", msg(err));
				session = null;
				note = "Running on the CPU (the graphics card path did not start) — each fill takes a few seconds.";
			}
		}
		if (!session) { session = await makeSession("wasm"); device = "wasm"; }
		if (session.inputNames.length < 2) throw new Error(`the model has inputs ${session.inputNames.join(", ")}, expected image + mask.`);
		modelBytes = null; // the session holds its own copy — free ~200 MB
		post({ type: "ready", device, note });
	} catch (e) {
		session = null;
		post({ type: "init-error", error: msg(e) });
	}
}

async function fill(m: Extract<RemoveWorkerIn, { type: "fill" }>) {
	try {
		if (!session) throw new Error("Remove is not loaded.");
		const t = performance.now();
		const p = await removeFill(m.rgba, m.w, m.h, m.hole, m.hardness, infer);
		if (!p) { post({ type: "empty", id: m.id }); return; }
		post({ type: "patch", id: m.id, x: p.x, y: p.y, w: p.w, h: p.h, rgba: p.rgba, ms: Math.round(performance.now() - t) }, [p.rgba.buffer]);
	} catch (e) {
		post({ type: "fill-error", id: m.id, error: msg(e) });
	}
}

// Fills run one after another (one model, one session).
let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<RemoveWorkerIn>) => {
	const m = e.data;
	if (m.type === "init") queue = queue.then(() => init(m.base, m.ortBase));
	else if (m.type === "fill") queue = queue.then(() => fill(m));
};

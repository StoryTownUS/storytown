/**
 * Object selection worker (Job 43) — SAM 2.1 Hiera Base+ in the browser via @huggingface/transformers.
 * Everything runs here, off the main thread; the picture never leaves the browser. Model + onnxruntime .wasm come
 * from OUR host only (`base` / `ortBase`); `allowRemoteModels = false` so a missing file is a loud error, never a
 * silent download from a third party. transformers.js keeps the files in the browser Cache API → instant + offline after.
 */
import { AutoProcessor, env, RawImage, Sam2Model, Tensor, type Processor } from "@huggingface/transformers";
import {
	maskAreas,
	OBJECT_MODEL,
	objectModelBytes,
	objectModelDtype,
	pickObjectMask,
	toModelBox,
	toModelPoint,
	upsampleMask,
	loadPercent,
	type ObjectDevice,
} from "@/lib/object-select";

export type ObjectPrompt =
	| { kind: "click"; x: number; y: number }
	| { kind: "box"; x0: number; y0: number; x1: number; y1: number };

export type ObjectWorkerIn =
	| { type: "init"; base: string; ortBase: string }
	| { type: "select"; id: number; key: string; w: number; h: number; rgba: Uint8ClampedArray; prompt: ObjectPrompt };

export type ObjectWorkerOut =
	| { type: "progress"; pct: number }
	| { type: "ready"; device: ObjectDevice; note?: string }
	| { type: "init-error"; error: string }
	| { type: "reading"; id: number }
	| { type: "mask"; id: number; w: number; h: number; mask: Uint8ClampedArray<ArrayBuffer>; area: number }
	| { type: "select-error"; id: number; error: string };

type Emb = Record<string, Tensor>;
let model: Sam2Model | null = null;
let processor: Processor | null = null;
let device: ObjectDevice = "wasm";
let cached: { key: string; emb: Emb } | null = null;

const post = (m: ObjectWorkerOut, transfer?: Transferable[]) =>
	(self as unknown as Worker).postMessage(m, transfer ?? []);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function hasWebGpu(): Promise<boolean> {
	const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
	if (!gpu) return false;
	try { return !!(await gpu.requestAdapter()); } catch { return false; }
}

async function load(dev: ObjectDevice) {
	const total = objectModelBytes(dev);
	const loaded = new Map<string, number>();
	let last = -1;
	const progress_callback = (p: { status?: string; file?: string; loaded?: number }) => {
		if (p.status !== "progress" || !p.file) return;
		loaded.set(p.file, p.loaded ?? 0);
		const pct = loadPercent(loaded, total);
		if (pct !== last) { last = pct; post({ type: "progress", pct }); }
	};
	const m = await Sam2Model.from_pretrained(OBJECT_MODEL.id, {
		revision: "main",
		device: dev,
		dtype: objectModelDtype(dev),
		progress_callback,
	} as Parameters<typeof Sam2Model.from_pretrained>[1]);
	const p = await AutoProcessor.from_pretrained(OBJECT_MODEL.id, { progress_callback } as Parameters<typeof AutoProcessor.from_pretrained>[1]);
	return { m: m as Sam2Model, p };
}

async function init(base: string, ortBase: string) {
	try {
		env.allowRemoteModels = false; // our host only — never huggingface.co at runtime
		env.allowLocalModels = true;
		env.localModelPath = base;
		env.useBrowserCache = true; // instant + offline after the first time
		const onnx = env.backends.onnx as { wasm?: { wasmPaths?: string } };
		if (onnx.wasm) onnx.wasm.wasmPaths = ortBase;
		let note: string | undefined;
		if (await hasWebGpu()) {
			try {
				({ m: model, p: processor } = await load("webgpu"));
				device = "webgpu";
			} catch (e) {
				note = `Graphics card path failed (${msg(e)}) — using the slower CPU path.`;
				console.warn("[object-select]", note);
			}
		}
		if (!model) {
			({ m: model, p: processor } = await load("wasm"));
			device = "wasm";
		}
		post({ type: "ready", device, note });
	} catch (e) {
		model = null; processor = null;
		post({ type: "init-error", error: msg(e) });
	}
}

async function select(m: Extract<ObjectWorkerIn, { type: "select" }>) {
	try {
		if (!model || !processor) throw new Error("Object selection is not ready yet.");
		if (m.rgba.length !== m.w * m.h * 4) throw new Error(`Picture is ${m.rgba.length} bytes, expected ${m.w}×${m.h}×4.`);
		if (cached?.key !== m.key) {
			post({ type: "reading", id: m.id });
			cached = null;
			const img = new RawImage(m.rgba, m.w, m.h, 4);
			const inputs = await processor(img);
			const emb = (await model.get_image_embeddings(inputs)) as Emb;
			cached = { key: m.key, emb };
		}
		const feeds: Record<string, Tensor> = { ...cached.emb };
		const pr = m.prompt;
		if (pr.kind === "click") {
			const [x, y] = toModelPoint(pr, m.w, m.h);
			feeds.input_points = new Tensor("float32", Float32Array.from([x, y]), [1, 1, 1, 2]);
			feeds.input_labels = new Tensor("int64", BigInt64Array.from([BigInt(1)]), [1, 1, 1]);
		} else {
			feeds.input_boxes = new Tensor("float32", Float32Array.from(toModelBox({ x: pr.x0, y: pr.y0 }, { x: pr.x1, y: pr.y1 }, m.w, m.h)), [1, 1, 4]);
		}
		const out = (await model(feeds)) as { iou_scores: Tensor; pred_masks: Tensor };
		const dims = out.pred_masks.dims; // [1, 1, 3, mh, mw]
		const mh = dims[dims.length - 2], mw = dims[dims.length - 1], planes = dims[dims.length - 3];
		const logits = out.pred_masks.data as Float32Array;
		const plane = mh * mw;
		const k = pickObjectMask(pr.kind, out.iou_scores.data as Float32Array, maskAreas(logits, planes, plane));
		const mask = upsampleMask(logits.subarray(k * plane, (k + 1) * plane), mw, mh, m.w, m.h);
		let n = 0;
		for (let i = 0; i < mask.length; i++) if (mask[i]) n++;
		post({ type: "mask", id: m.id, w: m.w, h: m.h, mask, area: n / mask.length }, [mask.buffer]);
	} catch (e) {
		post({ type: "select-error", id: m.id, error: msg(e) });
	}
}

self.onmessage = (e: MessageEvent<ObjectWorkerIn>) => {
	const m = e.data;
	if (m.type === "init") void init(m.base, m.ortBase);
	else if (m.type === "select") void select(m);
};

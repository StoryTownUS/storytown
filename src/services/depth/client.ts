/**
 * Depth engine (Job 46) — ONE shared worker per tab, loaded only when the Depth tool is first picked.
 * `prepare()` starts the load (idempotent; after an error it may be called again = Try again). `depth()` turns a picture
 * into a full-size depth map (0–255, 255 = nearest); `blur()` makes the Depth blur picture. State is a tiny external
 * store for React (`subscribe` / `getState`) so Properties can show "Getting depth ready… 40%" or the error.
 */
import { objectModelBase, ortWasmBase } from "@/lib/object-select";
import type { DepthBlurOpts } from "@/lib/depth";
import type { DepthDevice, DepthWorkerIn, DepthWorkerOut } from "./worker";

export type DepthEngineState =
	| { phase: "idle" }
	| { phase: "loading"; pct: number }
	| { phase: "ready"; device: DepthDevice; note?: string }
	| { phase: "error"; error: string };

type Img = { width: number; height: number; data: Uint8ClampedArray };
type Pending = { resolve: (a: Uint8ClampedArray) => void; reject: (e: Error) => void };

class DepthEngine {
	private worker: Worker | null = null;
	private state: DepthEngineState = { phase: "idle" };
	private listeners = new Set<() => void>();
	private pending = new Map<number, Pending>();
	private nextId = 1;
	private readyWaiters: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];

	getState = () => this.state;
	subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
	private set(s: DepthEngineState) { this.state = s; this.listeners.forEach(f => f()); }

	/** Start loading (first pick of the tool). No-op while loading / ready; after an error = try again. */
	prepare(): void {
		if (this.state.phase === "loading" || this.state.phase === "ready") return;
		try {
			if (typeof Worker === "undefined") throw new Error("This browser can't run background workers.");
			// Same host rule as Object selection / Remove: our site or our storage, never huggingface.co.
			const base = objectModelBase(process.env.NEXT_PUBLIC_LOCAL_AI_MODELS_URL, window.location.origin);
			this.worker?.terminate();
			const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
			this.worker = w;
			w.onmessage = (e: MessageEvent<DepthWorkerOut>) => this.onMessage(e.data);
			w.onerror = (e: ErrorEvent) => this.fail(`Depth stopped: ${e.message || "the worker crashed"}`);
			this.set({ phase: "loading", pct: 0 });
			w.postMessage({ type: "init", base, ortBase: ortWasmBase(base) } satisfies DepthWorkerIn);
		} catch (e) {
			this.fail(`Depth could not load: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	private fail(error: string) {
		console.error("[depth]", error);
		this.worker?.terminate();
		this.worker = null;
		this.set({ phase: "error", error });
		const err = new Error(error);
		this.pending.forEach(p => p.reject(err));
		this.pending.clear();
		this.readyWaiters.splice(0).forEach(r => r.reject(err));
	}

	private settle(id: number, f: (p: Pending) => void) {
		const p = this.pending.get(id);
		this.pending.delete(id);
		if (p) f(p);
	}

	private onMessage(m: DepthWorkerOut) {
		switch (m.type) {
			case "progress":
				if (this.state.phase === "loading") this.set({ phase: "loading", pct: m.pct });
				break;
			case "ready":
				this.set({ phase: "ready", device: m.device, note: m.note });
				this.readyWaiters.splice(0).forEach(r => r.resolve());
				break;
			case "init-error":
				this.fail(`Depth could not load: ${m.error}`);
				break;
			case "depth":
				this.settle(m.id, p => p.resolve(m.depth));
				break;
			case "blurred":
				this.settle(m.id, p => p.resolve(m.rgba));
				break;
			case "run-error":
				this.settle(m.id, p => p.reject(new Error(m.error)));
				break;
		}
	}

	private whenReady(): Promise<void> {
		if (this.state.phase === "ready") return Promise.resolve();
		if (this.state.phase !== "loading") this.prepare();
		if (this.state.phase === "error") return Promise.reject(new Error(this.state.error));
		return new Promise((resolve, reject) => this.readyWaiters.push({ resolve, reject }));
	}

	private send(m: DepthWorkerIn, transfer: Transferable[]): Promise<Uint8ClampedArray> {
		const w = this.worker;
		if (!w) return Promise.reject(new Error("Depth is not running."));
		return new Promise((resolve, reject) => {
			this.pending.set((m as { id: number }).id, { resolve, reject });
			w.postMessage(m, transfer);
		});
	}

	/** Picture (RGBA) → full-size depth map, 0–255 (255 = nearest). */
	async depth(img: Img): Promise<Uint8ClampedArray> {
		await this.whenReady();
		const rgba = new Uint8ClampedArray(img.data); // a copy goes to the worker; the editor keeps its picture
		return this.send({ type: "depth", id: this.nextId++, w: img.width, h: img.height, rgba }, [rgba.buffer]);
	}

	/** Picture + its depth map + focus point (picture px) → the Depth blur picture (RGBA, same size). */
	async blur(img: Img, depth: Uint8ClampedArray, focus: { x: number; y: number }, opts: DepthBlurOpts): Promise<Uint8ClampedArray> {
		await this.whenReady();
		const rgba = new Uint8ClampedArray(img.data), d = new Uint8ClampedArray(depth);
		return this.send({ type: "blur", id: this.nextId++, w: img.width, h: img.height, rgba, depth: d, focus, opts }, [rgba.buffer, d.buffer]);
	}
}

let engine: DepthEngine | null = null;
/** The one engine for this tab (created lazily — nothing loads until the tool is picked). */
export function depthEngine(): DepthEngine {
	engine ??= new DepthEngine();
	return engine;
}

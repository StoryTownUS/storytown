/**
 * Free Cut out engine (Job 45) — ONE shared worker per tab, loaded only when a free Cut out is first asked for.
 * `prepare()` starts the load (idempotent; after an error it may be called again = Try again), `cut()` sends the
 * picture and resolves with the mask at the picture's full size. State is a tiny external store for React
 * (`subscribe` / `getState`) so the panels can show "Getting cut out ready… 40%" or the error.
 */
import { objectModelBase, ortWasmBase } from "@/lib/object-select";
import type { CutOutWorkerIn, CutOutWorkerOut } from "./worker";

export type CutOutEngineState =
	| { phase: "idle" }
	| { phase: "loading"; pct: number }
	| { phase: "ready" }
	| { phase: "error"; error: string };

type Pending = { resolve: (m: { mask: Uint8ClampedArray<ArrayBuffer>; ms: number }) => void; reject: (e: Error) => void };

class CutOutEngine {
	private worker: Worker | null = null;
	private state: CutOutEngineState = { phase: "idle" };
	private listeners = new Set<() => void>();
	private pending = new Map<number, Pending>();
	private nextId = 1;
	private readyWaiters: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];

	getState = () => this.state;
	subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
	private set(s: CutOutEngineState) { this.state = s; this.listeners.forEach(f => f()); }

	/** Start loading. No-op while loading / ready; after an error = try again. */
	prepare(): void {
		if (this.state.phase === "loading" || this.state.phase === "ready") return;
		try {
			if (typeof Worker === "undefined") throw new Error("This browser can't run background workers.");
			// Same host rule as Object selection / Remove: our site or our storage, never huggingface.co.
			const base = objectModelBase(process.env.NEXT_PUBLIC_LOCAL_AI_MODELS_URL, window.location.origin);
			this.worker?.terminate();
			const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
			this.worker = w;
			w.onmessage = (e: MessageEvent<CutOutWorkerOut>) => this.onMessage(e.data);
			w.onerror = (e: ErrorEvent) => this.fail(`Cut out stopped: ${e.message || "the worker crashed"}`);
			this.set({ phase: "loading", pct: 0 });
			w.postMessage({ type: "init", base, ortBase: ortWasmBase(base) } satisfies CutOutWorkerIn);
		} catch (e) {
			this.fail(`Cut out could not load: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	private fail(error: string) {
		console.error("[cut out]", error);
		this.worker?.terminate();
		this.worker = null;
		this.set({ phase: "error", error });
		const err = new Error(error);
		this.pending.forEach(p => p.reject(err));
		this.pending.clear();
		this.readyWaiters.splice(0).forEach(r => r.reject(err));
	}

	private onMessage(m: CutOutWorkerOut) {
		switch (m.type) {
			case "progress":
				if (this.state.phase === "loading") this.set({ phase: "loading", pct: m.pct });
				break;
			case "ready":
				this.set({ phase: "ready" });
				this.readyWaiters.splice(0).forEach(r => r.resolve());
				break;
			case "init-error":
				this.fail(`Cut out could not load: ${m.error}`);
				break;
			case "mask": {
				const p = this.pending.get(m.id);
				this.pending.delete(m.id);
				p?.resolve({ mask: m.mask, ms: m.ms });
				break;
			}
			case "cut-error": {
				const p = this.pending.get(m.id);
				this.pending.delete(m.id);
				p?.reject(new Error(`Cut out failed: ${m.error}`));
				break;
			}
		}
	}

	private whenReady(): Promise<void> {
		if (this.state.phase === "ready") return Promise.resolve();
		if (this.state.phase !== "loading") this.prepare();
		if (this.state.phase === "error") return Promise.reject(new Error(this.state.error));
		return new Promise((resolve, reject) => this.readyWaiters.push({ resolve, reject }));
	}

	/** Picture (RGBA) → its mask (0–255) at the SAME full size. Loads the model first if needed. */
	async cut(img: { width: number; height: number; data: Uint8ClampedArray }): Promise<{ mask: Uint8ClampedArray<ArrayBuffer>; ms: number }> {
		await this.whenReady();
		const w = this.worker;
		if (!w) throw new Error("Cut out is not running.");
		const id = this.nextId++;
		const rgba = new Uint8ClampedArray(img.data); // a copy goes to the worker; the editor keeps its picture
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			w.postMessage({ type: "cut", id, w: img.width, h: img.height, rgba } satisfies CutOutWorkerIn, [rgba.buffer]);
		});
	}
}

let engine: CutOutEngine | null = null;
/** The one engine for this tab (created lazily — nothing loads until a free Cut out is asked for). */
export function cutOutEngine(): CutOutEngine {
	engine ??= new CutOutEngine();
	return engine;
}

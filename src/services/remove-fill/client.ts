/**
 * Remove engine (Job 44) — ONE shared worker per tab, loaded only when the Remove tool is first picked.
 * `prepare()` starts the load (idempotent; after an error it may be called again = Try again), `fill()` sends the
 * picture + the hole and resolves with a soft-edged patch (doc px) or null (nothing marked). State is a tiny external
 * store for React (`subscribe` / `getState`) so Properties can show "Getting remove ready… 40%" or the error.
 */
import { objectModelBase, ortWasmBase } from "@/lib/object-select";
import type { FillPatch } from "@/lib/remove-fill";
import type { RemoveDevice, RemoveWorkerIn, RemoveWorkerOut } from "./worker";

export type RemoveEngineState =
	| { phase: "idle" }
	| { phase: "loading"; pct: number }
	| { phase: "ready"; device: RemoveDevice; note?: string }
	| { phase: "error"; error: string };

type Pending = { resolve: (p: (FillPatch & { ms: number }) | null) => void; reject: (e: Error) => void };

class RemoveEngine {
	private worker: Worker | null = null;
	private state: RemoveEngineState = { phase: "idle" };
	private listeners = new Set<() => void>();
	private pending = new Map<number, Pending>();
	private nextId = 1;
	private readyWaiters: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];

	getState = () => this.state;
	subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
	private set(s: RemoveEngineState) { this.state = s; this.listeners.forEach(f => f()); }

	/** Start loading (first pick of the tool). No-op while loading / ready; after an error = try again. */
	prepare(): void {
		if (this.state.phase === "loading" || this.state.phase === "ready") return;
		try {
			if (typeof Worker === "undefined") throw new Error("This browser can't run background workers.");
			// Same host rule as Object selection: our site or our storage, never huggingface.co.
			const base = objectModelBase(process.env.NEXT_PUBLIC_LOCAL_AI_MODELS_URL, window.location.origin);
			this.worker?.terminate();
			const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
			this.worker = w;
			w.onmessage = (e: MessageEvent<RemoveWorkerOut>) => this.onMessage(e.data);
			w.onerror = (e: ErrorEvent) => this.fail(`Remove stopped: ${e.message || "the worker crashed"}`);
			this.set({ phase: "loading", pct: 0 });
			w.postMessage({ type: "init", base, ortBase: ortWasmBase(base) } satisfies RemoveWorkerIn);
		} catch (e) {
			this.fail(`Remove could not load: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	private fail(error: string) {
		console.error("[remove]", error);
		this.worker?.terminate();
		this.worker = null;
		this.set({ phase: "error", error });
		const err = new Error(error);
		this.pending.forEach(p => p.reject(err));
		this.pending.clear();
		this.readyWaiters.splice(0).forEach(r => r.reject(err));
	}

	private onMessage(m: RemoveWorkerOut) {
		switch (m.type) {
			case "progress":
				if (this.state.phase === "loading") this.set({ phase: "loading", pct: m.pct });
				break;
			case "ready":
				this.set({ phase: "ready", device: m.device, note: m.note });
				this.readyWaiters.splice(0).forEach(r => r.resolve());
				break;
			case "init-error":
				this.fail(`Remove could not load: ${m.error}`);
				break;
			case "patch": {
				const p = this.pending.get(m.id);
				this.pending.delete(m.id);
				p?.resolve({ x: m.x, y: m.y, w: m.w, h: m.h, rgba: m.rgba, ms: m.ms });
				break;
			}
			case "empty": {
				const p = this.pending.get(m.id);
				this.pending.delete(m.id);
				p?.resolve(null);
				break;
			}
			case "fill-error": {
				const p = this.pending.get(m.id);
				this.pending.delete(m.id);
				p?.reject(new Error(m.error));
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

	/** Picture (RGBA, doc size) + hole (0–255, doc size) → the fill patch, or null when nothing is marked. */
	async fill(img: { width: number; height: number; data: Uint8ClampedArray }, hole: Uint8ClampedArray, hardness: number): Promise<(FillPatch & { ms: number }) | null> {
		await this.whenReady();
		const w = this.worker;
		if (!w) throw new Error("Remove is not running.");
		const id = this.nextId++;
		const rgba = new Uint8ClampedArray(img.data); // a copy goes to the worker; the editor keeps its picture
		const h = new Uint8ClampedArray(hole);
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			w.postMessage({ type: "fill", id, w: img.width, h: img.height, rgba, hole: h, hardness } satisfies RemoveWorkerIn, [rgba.buffer, h.buffer]);
		});
	}
}

let engine: RemoveEngine | null = null;
/** The one engine for this tab (created lazily — nothing loads until the tool is picked). */
export function removeEngine(): RemoveEngine {
	engine ??= new RemoveEngine();
	return engine;
}

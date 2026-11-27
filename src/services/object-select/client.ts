/**
 * Object selection engine (Job 43) — ONE shared worker per tab, loaded only when the tool is first picked.
 * `prepare()` starts the load (idempotent; after an error it may be called again = retry), `select()` sends the
 * picture + a click / box and resolves with a doc-size 0/255 mask. State is a tiny external store for React
 * (`subscribe` / `getState`) so the Properties line can show "Getting object selection ready… 40%" or the error.
 */
import { objectModelBase, ortWasmBase, type ObjectDevice } from "@/lib/object-select";
import type { ObjectPrompt, ObjectWorkerIn, ObjectWorkerOut } from "./worker";

export type ObjectEngineState =
	| { phase: "idle" }
	| { phase: "loading"; pct: number }
	| { phase: "ready"; device: ObjectDevice; reading: boolean; note?: string }
	| { phase: "error"; error: string };

export interface ObjectMask { w: number; h: number; mask: Uint8ClampedArray<ArrayBuffer>; area: number }

type Pending = { resolve: (m: ObjectMask) => void; reject: (e: Error) => void };

class ObjectSelectEngine {
	private worker: Worker | null = null;
	private state: ObjectEngineState = { phase: "idle" };
	private listeners = new Set<() => void>();
	private pending = new Map<number, Pending>();
	private nextId = 1;
	private readyWaiters: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];

	getState = () => this.state;
	subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
	private set(s: ObjectEngineState) { this.state = s; this.listeners.forEach(f => f()); }

	/** Start loading (first pick of the tool). No-op while loading / ready; after an error = try again. */
	prepare(): void {
		if (this.state.phase === "loading" || this.state.phase === "ready") return;
		try {
			if (typeof Worker === "undefined") throw new Error("This browser can't run background workers.");
			const base = objectModelBase(process.env.NEXT_PUBLIC_LOCAL_AI_MODELS_URL, window.location.origin);
			this.worker?.terminate();
			const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
			this.worker = w;
			w.onmessage = (e: MessageEvent<ObjectWorkerOut>) => this.onMessage(e.data);
			w.onerror = (e: ErrorEvent) => this.fail(`Object selection stopped: ${e.message || "the worker crashed"}`);
			this.set({ phase: "loading", pct: 0 });
			w.postMessage({ type: "init", base, ortBase: ortWasmBase(base) } satisfies ObjectWorkerIn);
		} catch (e) {
			this.fail(e instanceof Error ? e.message : String(e));
		}
	}

	private fail(error: string) {
		console.error("[object-select]", error);
		this.worker?.terminate();
		this.worker = null;
		this.set({ phase: "error", error });
		const err = new Error(error);
		this.pending.forEach(p => p.reject(err));
		this.pending.clear();
		this.readyWaiters.splice(0).forEach(r => r.reject(err));
	}

	private onMessage(m: ObjectWorkerOut) {
		switch (m.type) {
			case "progress":
				if (this.state.phase === "loading") this.set({ phase: "loading", pct: m.pct });
				break;
			case "ready":
				this.set({ phase: "ready", device: m.device, reading: false, note: m.note });
				this.readyWaiters.splice(0).forEach(r => r.resolve());
				break;
			case "init-error":
				this.fail(`Object selection could not load: ${m.error}`);
				break;
			case "reading":
				if (this.state.phase === "ready") this.set({ ...this.state, reading: true });
				break;
			case "mask": {
				const p = this.pending.get(m.id);
				this.pending.delete(m.id);
				if (this.state.phase === "ready" && this.pending.size === 0) this.set({ ...this.state, reading: false });
				p?.resolve({ w: m.w, h: m.h, mask: m.mask, area: m.area });
				break;
			}
			case "select-error": {
				const p = this.pending.get(m.id);
				this.pending.delete(m.id);
				if (this.state.phase === "ready") this.set({ ...this.state, reading: false });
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

	/** Picture (RGBA, doc size) + click / box → mask. `key` = picture fingerprint (the worker re-reads only on change). */
	async select(img: { width: number; height: number; data: Uint8ClampedArray }, key: string, prompt: ObjectPrompt): Promise<ObjectMask> {
		await this.whenReady();
		const w = this.worker;
		if (!w) throw new Error("Object selection is not running.");
		const id = this.nextId++;
		const rgba = new Uint8ClampedArray(img.data); // a copy goes to the worker; the editor keeps its sample
		return new Promise<ObjectMask>((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			w.postMessage({ type: "select", id, key, w: img.width, h: img.height, rgba, prompt } satisfies ObjectWorkerIn, [rgba.buffer]);
		});
	}
}

let engine: ObjectSelectEngine | null = null;
/** The one engine for this tab (created lazily — nothing loads until the tool is picked). */
export function objectSelectEngine(): ObjectSelectEngine {
	engine ??= new ObjectSelectEngine();
	return engine;
}
export type { ObjectPrompt };

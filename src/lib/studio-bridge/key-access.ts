/* ─── Studio Bridge — "What can my keys run?" (ONE answer) ─── */
/*
 * Owner rule (2026-11-05): the app runs on WHATEVER keys the user brings. The Bridge is the only
 * place that knows what each key unlocks. Every "is this available?", "which keys could run this?"
 * and "needs a key" message in the app must come from here — derived from the manifests — never
 * from a hand-kept key list, engine list or message in a feature file.
 *
 * Pure + synchronous: safe on the server, in the browser and in tests. Reads PROVIDERS only.
 */

import { PROVIDERS } from './registry';
import { resolveKey, type KeyBag } from '@/lib/ai/key-bag';
import type { Capability, CapabilityCategory, ProviderManifest } from './types';
import { CAPABILITY_CATEGORY } from './types';
import { LOCAL_TOOLS, type LocalTool } from './local-tools';
import { gridCellsFor, gridCellRunTruth } from './cell-facts';
import type { CellTruth, TruthContext } from './cell-truth';

/** One kind of key the user can bring (grouped from the manifests by their key field). */
export interface KeyKind {
    /** providerStore field the user fills (e.g. 'falKey'). */
    clientField: string;
    /** Bag name the server uses (e.g. 'FAL_KEY'). */
    envVar: string;
    /** Maker / service name shown to the user (e.g. 'fal.ai'). */
    label: string;
    /** True for the user's own machine (ComfyUI, Ollama) — a URL, not a secret. */
    local: boolean;
    /** Where to get one. */
    signupUrl: string;
}

/** What one capability looks like against the user's keys. */
export interface CapabilityAccess {
    capability: Capability;
    /** Proven engines the user's keys can run now (priority order) — what route() will use. */
    ready: ProviderManifest[];
    /** Engines the user's keys reach but that are not proven by a real run yet. */
    unproven: ProviderManifest[];
    /** Keys the user does NOT hold that would unlock a proven engine for this capability. */
    unlockWith: KeyKind[];
    /** Free tools that do this on the user's own computer (no key). */
    onDevice: LocalTool[];
}

const live = (): ProviderManifest[] => PROVIDERS.filter(m => !m.comingSoon);

const hasKey = (bag: KeyBag | undefined, m: ProviderManifest): boolean => {
    if (!bag) return false;
    const v = resolveKey(bag, m.auth.envVar);
    return !!v && v.length > 0;
};

/** Every kind of key the app accepts, derived from the manifests (one row per key field). */
export function allKeyKinds(): KeyKind[] {
    const byField = new Map<string, KeyKind>();
    for (const m of live()) {
        const f = m.auth.clientField;
        if (!f || byField.has(f)) continue;
        byField.set(f, {
            clientField: f,
            envVar: m.auth.envVar,
            label: m.organization,
            local: !!m.local || m.auth.type === 'none',
            signupUrl: m.auth.signupUrl,
        });
    }
    return [...byField.values()];
}

/** The answer for one capability. */
export function accessFor(capability: Capability, bag?: KeyBag): CapabilityAccess {
    const capable = live()
        .filter(m => m.capabilities.includes(capability))
        .sort((a, b) => a.priority - b.priority);
    const reachable = capable.filter(m => hasKey(bag, m));
    const kinds = allKeyKinds();
    const unlockFields = new Set(
        capable.filter(m => m.wireVerified && !hasKey(bag, m)).map(m => m.auth.clientField),
    );
    return {
        capability,
        ready: reachable.filter(m => m.wireVerified),
        unproven: reachable.filter(m => !m.wireVerified),
        unlockWith: kinds.filter(k => unlockFields.has(k.clientField) && !k.local),
        onDevice: LOCAL_TOOLS.filter(t => t.capability === capability),
    };
}

/** Can the user's keys run this capability through the Bridge right now? */
export function canRun(capability: Capability, bag?: KeyBag): boolean {
    return accessFor(capability, bag).ready.length > 0;
}

/** Can the user's keys reach ANY engine for this capability, proven or not yet test-run? A picked engine runs
 *  on a key alone (owner 2026-11-09: picked = runs; auto = proven first) — so a tool is never locked for it. */
export function canReach(capability: Capability, bag?: KeyBag): boolean {
    const a = accessFor(capability, bag);
    return a.ready.length + a.unproven.length > 0;
}

/** Does the user hold at least one key that runs anything in this category (e.g. 'llm', 'audio')? */
export function canRunCategory(category: CapabilityCategory, bag?: KeyBag): boolean {
    return (Object.keys(CAPABILITY_CATEGORY) as Capability[])
        .filter(c => CAPABILITY_CATEGORY[c] === category)
        .some(c => canRun(c, bag));
}

/** Does the user hold ANY key the Bridge knows (the first-run gate / "connected" count)? */
export function heldKeyKinds(bag?: KeyBag): KeyKind[] {
    if (!bag) return [];
    return allKeyKinds().filter(k => {
        const v = resolveKey(bag, k.envVar);
        return !!v && v.length > 0;
    });
}

/**
 * Plain "needs a key" sentence, built from the manifests. Empty string when the user can already
 * run it. Example: "Add a key from OpenRouter, fal.ai or Google to do this."
 */
export function missingKeyMessage(capability: Capability, bag?: KeyBag): string {
    const a = accessFor(capability, bag);
    if (a.ready.length > 0) return '';
    if (a.unproven.length > 0) {
        return `Your keys reach ${a.unproven.map(m => m.name).join(', ')} — not yet test-run on StoryTown, so it isn't picked automatically. Pick it by name to run it.`;
    }
    const names = [...new Set(a.unlockWith.map(k => k.label))];
    if (names.length === 0) return 'No engine in the app can do this yet.';
    const list = names.length === 1 ? names[0]
        : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
    return `Add a key from ${list} to do this.`;
}

/* ─── GRID-HONEST: the run gate for ONE model on ONE door ───
 * The question "may this pick run in this browser now?" is answered by cellTruth over the pick's
 * GRID cell — the SAME answer the Models page, the AD's listModels and the menus give. A pick that
 * is not a GRID cell never runs (the grid is the app's whole list). Called before route() by the
 * shot run (segment-provider-pick `gateShotRun`). */
export interface RunGate {
    allowed: boolean;
    /** cellTruth's answer for the pick's cell (null = the pick is not in GRID). */
    truth: CellTruth | null;
    /** '' when allowed; otherwise the real reason, in plain words. */
    reason: string;
}

export function runGate(manifestId: string, modelId: string | undefined, ctx: TruthContext): RunGate {
    const cells = gridCellsFor(manifestId, modelId);
    if (!cells.length) {
        return { allowed: false, truth: null, reason: `${modelId ?? manifestId} on ${manifestId} is not in the app's model list, so it can't run — nothing was made. Pick another model.` };
    }
    const truths = cells.map((c) => gridCellRunTruth(c, ctx));
    const ok = truths.find((t) => t.usable);
    const t = ok ?? truths[0];
    return { allowed: !!ok, truth: t, reason: ok ? '' : `${t.reason} Nothing was made.` };
}

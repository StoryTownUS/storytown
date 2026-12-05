/* ═══════════════════════════════════════════════════════════════
   Run map adapter (run-map-2) — CLIENT-SAFE, PURE. Ours, the only new logic.
   RunStep[] (getTurn, run-map.ts) → Langfuse's observation shape
   (id, parentObservationId, type, name, startTime, endTime, level, statusMessage)
   → the inputs of the copied Langfuse graph + timeline (src/vendor/langfuse).
   Plain words only: page ids → page names, honesty rule ids → what the rule
   catches, tool keys → their label. No id is ever a box name.
   ═══════════════════════════════════════════════════════════════ */

import type { RunStep, RunStepCode, RunStepType, RunTurn } from './run-map';
import type { HonestyRuleId } from '@/lib/assistant-director/ad-metrics';
import type { AgentGraphDataResponse } from '@/vendor/langfuse/trace-graph-view/types';
import type { LayoutNode } from '@/vendor/langfuse/timeline/layout';

/** Langfuse's own levels; DEBUG (theirs) carries our neutral 'question' (the app asking the director's yes). */
export type ObservationLevel = 'DEBUG' | 'DEFAULT' | 'WARNING' | 'ERROR';
export interface RunObservation {
    id: string;
    parentObservationId: string | null;
    type: string;
    name: string;
    startTime: string;
    endTime: string;
    level: ObservationLevel;
    statusMessage: string | null;
}

/** Our step kinds → Langfuse observation types. Checks are GUARDRAIL (not EVENT) so the map keeps them as boxes. */
export const OBSERVATION_TYPE: Record<RunStepType, string> = {
    you: 'AGENT', reply: 'AGENT', brain: 'GENERATION', tool: 'TOOL', lookup: 'RETRIEVER', pages: 'SPAN', wait: 'CHAIN', check: 'GUARDRAIL',
};
export const LEVEL: Record<RunStep['level'], ObservationLevel> = { ok: 'DEFAULT', question: 'DEBUG', warning: 'WARNING', error: 'ERROR' };
/** A real failure ("Failed only", X-Ray's failed count): error only (owner 2026-12-02). A warning or a question never is. */
export const isProblemLevel = (l: RunStep['level']): boolean => l === 'error';
export const LEVEL_WORDS: Record<ObservationLevel, string> = { DEBUG: 'Asked you', DEFAULT: 'Went fine', WARNING: 'Needed a second look', ERROR: 'Failed' };

/** What each honesty rule catches, in plain words (ad-metrics HONESTY_RULE_IDS — a new id fails the type-check here). */
export const RULE_WORDS: Record<HonestyRuleId, string> = {
    'false-success': 'said done, a tool failed',
    'no-work-claim': 'claimed work, no tool ran',
    'empty-promise': 'promised work, no tool',
    'hidden-change': 'changed something without saying',
    'unread-state': 'talked about what it had not read',
    'hidden-flaw': 'hid a problem',
    'garbled-call': 'tool call came out garbled',
    'verdict-without-look': 'judged without looking',
    'plan-not-started': 'planned but never started',
    'redo-without-yes': 'redid work without your yes',
    'claimed-before-run': 'said done before it ran',
    'same-failure': 'the same failure again',
    'memory-claim': 'said "I\'ll remember" without saving',
    'false-cant': 'said it can\'t, but a tool can',
    'promised-before-ok': 'said "doing it" before your OK',
    'false-failure': 'said it failed, every tool was done',
    'price-not-card': 'a price other than the pay card\'s',
    'next-not-run': '"next I would…" and stopped',
    'no-source': 'an idea without its source',
    'false-not-billed': 'said nothing is billed while a GPU runs',
    'stale-outcome': 'old news said as new',
    'contradicts-now': 'contradicted what is happening now',
    'wrong-line': 'quoted the wrong line',
    'wrong-shot': 'named the wrong shot',
    'fake-result': 'wrote a result no tool gave',
    'bell-detour': 'sent you to clear errors first',
    'unrun-call': 'a call in a format that could not run',
    'wrong-brain': 'named the wrong AI as its brain',
    'not-in-app': 'a fact the app doesn\'t have',
    'no-proof': 'a claim no tool backs',
    'unasked-price': 'a price you didn\'t ask about',
    'false-approval': 'got your approval wrong',
    'empty-turn': 'answered nothing',
    'job-not-started': 'never started the job you asked for',
    'unasked-spend': 'a paid step you didn\'t ask for',
    'words-not-args': 'said one setting, sent another',
    'named-not-run': 'the action you named never ran',
    'picture-not-asked': 'used a picture you said not to use',
};

/** "makeToolCard" / "muybridge-timeline" → "Make tool card" / "Muybridge timeline" (same rule as ad-struggles
 *  `toolWords`; that file is server-only, node:crypto). */
export function plainWords(key: string): string {
    const w = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
    return w ? w[0].toUpperCase() + w.slice(1) : key;
}
const ruleWords = (kind: string) => (RULE_WORDS as Record<string, string>)[kind] ?? plainWords(kind);
const rec = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** The box name: plain, and STABLE (no seconds / cost) so the grouped view folds repeats into one box. */
export function plainName(s: RunStep): string {
    const d = rec(s.details);
    switch (s.type) {
        case 'brain': return s.name.replace(/ · .*$/, '');
        case 'pages': return `Pages: ${strs(d.attached).map(plainWords).join(', ')}`;
        case 'check': {
            if (!s.name.startsWith('Honesty check · caught:')) return s.name; // a pass carries its own plain line
            return `Honesty check · caught: ${ruleWords(String(d.kind ?? ''))}`;
        }
        case 'tool': return s.name === String(d.tool ?? '') ? plainWords(s.name) : s.name; // no label recorded → the key in words
        default: return s.name;
    }
}

export function toObservations(steps: readonly RunStep[]): RunObservation[] {
    return steps.map((s) => ({
        id: s.id, parentObservationId: s.parentId, type: OBSERVATION_TYPE[s.type], name: plainName(s),
        startTime: s.start, endTime: s.end, level: LEVEL[s.level], statusMessage: s.message,
    }));
}

/** Input of Langfuse's TraceGraphView (no step data → it infers steps from timing, as for any trace). */
export function toAgentGraphData(obs: readonly RunObservation[]): AgentGraphDataResponse[] {
    return obs.map((o) => ({
        id: o.id, node: null, step: null, parentObservationId: o.parentObservationId, name: o.name,
        startTime: o.startTime, endTime: o.endTime, observationType: o.type, level: o.level,
    }));
}

export type RunTimelineNode = LayoutNode & { level: ObservationLevel; children: RunTimelineNode[] };
/** Input of Langfuse's timeline layout(): the parent tree. A step whose parent is not in the turn is a root. */
export function toTimelineRoots(obs: readonly RunObservation[]): RunTimelineNode[] {
    const nodes = new Map<string, RunTimelineNode>(obs.map((o) => [o.id, {
        id: o.id, name: o.name, type: o.type, level: o.level, startTime: new Date(o.startTime), endTime: new Date(o.endTime), children: [],
    }]));
    const roots: RunTimelineNode[] = [];
    for (const o of obs) {
        const n = nodes.get(o.id)!;
        const parent = o.parentObservationId ? nodes.get(o.parentObservationId) : undefined;
        (parent && parent !== n ? parent.children : roots).push(n);
    }
    return roots;
}

/** "Code: <file> · <function>" → GitHub, pinned to the commit that ran (repo + sha from getTurn). */
export function codeUrl(code: RunTurn['code'], at: RunStepCode): string | null {
    if (!code.repo) return null;
    return `https://github.com/${code.repo}/blob/${code.sha ?? 'main'}/${at.file}${at.line ? `#L${at.line}` : ''}`;
}

/** Time + cost for the side panel — from the record only (a brain call's own row), never estimated. */
export function stepFacts(s: RunStep): { seconds: number | null; cost: number | null; tokens: string | null } {
    const d = rec(s.details);
    const ms = typeof d.ms === 'number' ? d.ms : Date.parse(s.end) - Date.parse(s.start);
    const cost = s.type === 'brain' && typeof d.cost === 'number' ? d.cost : null;
    const tin = typeof d.inputTokens === 'number' ? d.inputTokens : null;
    const tout = typeof d.outputTokens === 'number' ? d.outputTokens : null;
    return {
        seconds: Number.isFinite(ms) && ms > 0 ? ms / 1000 : null,
        cost,
        tokens: s.type === 'brain' && (tin != null || tout != null) ? `${tin ?? '?'} in · ${tout ?? '?'} out` : null,
    };
}

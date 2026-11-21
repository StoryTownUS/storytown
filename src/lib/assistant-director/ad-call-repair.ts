/* ═══════════════════════════════════════════════════════════════
   AD-CALL-1 · Call repair — PURE. What the executor says when the AD's call is a little off.
   ───────────────────────────────────────────────────────────────
   From the owner's "Where the AD struggles" list (65 of 201 failures = the AD asked wrongly):
   - a call with NO tool name → a plain "say which tool" (counted as garbled, never "Unknown tool undefined");
   - a name that isn't a tool → the 3 closest real tool keys + their plain label ("did you mean");
   - a value outside a fixed list (an enum) → the ONE clearly meant choice (case / spaces / a unique start /
     a one-letter typo), said back; several close → listed, never guessed; none → the old refusal.
   No app imports: the executor hands in the tools and the choices.
   ═══════════════════════════════════════════════════════════════ */

/** The reply to a call that named no tool (the model's step, a bridge caller's wrong shape…). */
export const NO_TOOL_NAME_MESSAGE =
    'Your last step had no tool name, so nothing ran. Say which tool: { "tool": "<toolKey>", "args": { … } } with an exact key from your list.';

/** Lower-case letters and digits only: "INT. Rosie's" → "introsies". */
export const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Edit distance with swaps of two neighbours (optimal string alignment). */
export function editDistance(a: string, b: string): number {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array<number>(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
    }
    return d[m][n];
}

/* ─── Did you mean (unknown tool names) ─── */

const STOP = new Set(['a', 'an', 'the', 'i', 'am', 'is', 'to', 'of', 'my', 'for', 'and', 'in', 'on', 'it', 'all']);
/** Words a model uses for a tool's words ("whoAmI" → the project read; "getScene" → readScene). */
const SYNONYMS: Record<string, readonly string[]> = {
    who: ['read', 'project'], whoami: ['read', 'project'], me: ['project'], identity: ['project'], info: ['read'],
    get: ['read', 'list'], fetch: ['read'], show: ['read', 'list'], view: ['read'], see: ['read'], look: ['read'],
    describe: ['read'], inspect: ['read'], status: ['read'], state: ['read'],
    create: ['add', 'make'], new: ['add', 'make'], generate: ['make'], render: ['make'],
    remove: ['delete'], del: ['delete'], erase: ['delete'], clear: ['delete'],
    edit: ['set', 'change'], update: ['set', 'change'], modify: ['set', 'change'], change: ['set'], set: ['change'],
    go: ['open'], navigate: ['open'], goto: ['open'], switch: ['open'],
    image: ['picture'], img: ['picture'], photo: ['picture'], frame: ['picture'], picture: ['image'],
    video: ['clip'], clip: ['video'], movie: ['video'], film: ['project'],
    script: ['scene', 'screenplay'], screenplay: ['script'], lines: ['line'], write: ['add'],
    tools: ['tool'], more: ['more'], camera: ['camera', 'shot'],
};

/** "writeSceneLines" → ["write", "scene", "line"] (lower case, a trailing plural s dropped). */
export function nameWords(s: string): string[] {
    return s
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
        .toLowerCase().split(/[^a-z0-9]+/)
        .filter((w) => w && !STOP.has(w))
        .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

export interface NamedTool { key: string; label: string }

/**
 * The `n` real tools closest to a name that isn't one, best first; ties keep registry order (stable).
 * Score = how alike the two keys are as letters + how many of the tool's own words the name says
 * (directly or by a common synonym) + a little for its plain label.
 */
export function closestTools<T extends NamedTool>(name: string, tools: readonly T[], n = 3): T[] {
    const q = squash(name);
    const qWords = nameWords(name);
    const asked = new Set<string>([...qWords, q]);
    for (const w of [...asked]) for (const s of SYNONYMS[w] ?? []) asked.add(s);
    const scored = tools.map((t, i) => {
        const k = t.key.toLowerCase();
        const letters = q ? 1 - editDistance(q, k) / Math.max(q.length, k.length) : 0;
        const kw = nameWords(t.key);
        const words = kw.length ? kw.filter((w) => asked.has(w)).length / kw.length : 0;
        const lw = nameWords(t.label);
        const label = lw.length ? lw.filter((w) => asked.has(w)).length / lw.length : 0;
        const inside = q.length >= 4 && (k.includes(q) || q.includes(k)) ? 0.3 : 0;
        return { t, i, score: letters + 0.8 * words + 0.2 * label + inside };
    });
    scored.sort((a, b) => b.score - a.score || a.i - b.i);
    return scored.slice(0, n).map((s) => s.t);
}

/** The reply to an unknown tool name: the 3 closest real keys with their plain use. Nothing ran. */
export function unknownToolMessage(name: string, tools: readonly NamedTool[]): string {
    const near = closestTools(name, tools, 3);
    const list = near.map((t) => `${t.key} (${t.label.toLowerCase()})`).join(', ');
    return `There is no tool called "${name}", so nothing ran. Did you mean ${list}? Call the one you meant by its exact key.`;
}

/* ─── A value outside a fixed list ─── */

export type ChoicePick = { pick: string } | { several: string[] } | { none: true };

/**
 * Which ONE of `choices` does `value` clearly mean? Tried in order, each step only if the one before found
 * nothing: same letters ignoring case/spaces/punctuation → a unique start ("story" → storyboard, or
 * "storyboards" → storyboard) → a one-letter typo (two for long words). One hit = pick; several = several.
 */
export function closeChoice(value: string, choices: readonly string[]): ChoicePick {
    const v = squash(value);
    if (!v) return { none: true };
    const steps: ((c: string) => boolean)[] = [
        (c) => squash(c) === v,
        (c) => { const s = squash(c); return (v.length >= 3 && s.startsWith(v)) || (s.length >= 3 && v.startsWith(s)); },
        (c) => { const s = squash(c); const most = Math.max(s.length, v.length) >= 8 ? 2 : 1; return Math.min(s.length, v.length) >= 4 && editDistance(s, v) <= most; },
    ];
    for (const fits of steps) {
        const hits = choices.filter(fits);
        if (hits.length === 1) return { pick: hits[0] };
        if (hits.length > 1) return { several: [...hits] };
    }
    return { none: true };
}

/** The receipt words when a close value was used: ` (used "develop" for "Develop")`. */
export function usedLine(param: string, used: string, said: unknown): string {
    return `(${param}: used "${used}" for "${String(said)}")`;
}

/**
 * A scene named in words where its number belongs (readScene { scene: "INT. ROSIE'S DINER - DAY" }) → its
 * number from the script map. "Scene 3" / "#3" → 3. The same heading (ignoring case and punctuation), else the
 * ONE heading that contains the words. Two scenes fit → both listed, never a guess. Nothing fits → null.
 */
export function pickSceneNumber(text: string, scenes: readonly { n: number; heading: string }[]):
    { value: number; said: string } | { choices: string[] } | null {
    const num = /^\s*(?:scene\s*)?(?:no\.?\s*)?#?\s*(\d+)\s*[.:)]?\s*$/i.exec(text);
    if (num) return { value: Number(num[1]), said: `scene ${Number(num[1])}` };
    const v = squash(text);
    if (v.length < 3) return null;
    const real = scenes.filter((s) => s.n > 0);
    const say = (s: { n: number; heading: string }) => `scene ${s.n} (${s.heading})`;
    for (const fits of [(h: string) => h === v, (h: string) => v.length >= 4 && h.includes(v)]) {
        const hits = real.filter((s) => fits(squash(s.heading)));
        if (hits.length === 1) return { value: hits[0].n, said: say(hits[0]) };
        if (hits.length > 1) return { choices: hits.map(say) };
    }
    return null;
}

/* ─── The live bridge's own call shapes (dev tests through window.__adMcpLiveBridge) ─── */

/**
 * A bridge caller's call → { tool, args }. Accepts the house shape { tool, args }, the MCP SDK shape
 * { name, arguments } and a bare tool name (+ args). Anything else → tool '' (the executor then says
 * "no tool name" loudly). The cause of `Unknown tool "undefined"` ×12: SDK-shaped calls reached the executor.
 */
export function bridgeCallOf(raw: unknown, args?: unknown): { tool: string; args: Record<string, unknown> } {
    const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
    if (typeof raw === 'string') return { tool: raw.trim(), args: obj(args) };
    const r = obj(raw);
    const name = typeof r.tool === 'string' ? r.tool : typeof r.name === 'string' ? r.name : '';
    return { tool: name.trim(), args: obj(r.args ?? r.arguments) };
}

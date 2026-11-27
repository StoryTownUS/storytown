/**
 * AD tools for the Make box (owner 2026-11-13, phase 2: "the AD fills a Make card, never presses Generate").
 * ONE action, three doors: fillMakeBox writes through lib/make-box/make-fill — the SAME doors the director's hand uses in
 * the box (the shot's own store write, the canvas's own wire doors, the box store). It opens the Make box filled and
 * NEVER calls Generate (spends nothing; the director presses Generate). Its reply is built from the box's state read
 * AFTER the fill (readMakeBox), never from the request. readMakeBox is look-only.
 * Read-back (CONFIRMS): MAKE_BOX_READ_BACKS reads the box again and compares it with the call, field by field.
 */
import type { ADTool, ADToolResult } from './ad-types';
import { type Confirm, yes, no, arg } from './ad-read-back-kit';
import type { FillArgs } from '@/lib/make-box/make-fill';

const fill = () => import('@/lib/make-box/make-fill');

/** refs as a list or "id1, id2". */
const idList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(',') : []).map((s) => s.trim()).filter(Boolean);
const num = (v: unknown) => (v == null || v === '' ? undefined : Number(v));

function fillArgsOf(args: Record<string, unknown>): FillArgs {
    const s = (k: string) => (args[k] == null || args[k] === '' ? undefined : String(args[k]));
    return { mode: s('mode') as FillArgs['mode'], target: s('target'), refs: idList(args.refs), firstFrame: s('firstFrame'), lastFrame: s('lastFrame'),
        prompt: args.prompt == null ? undefined : String(args.prompt), engine: s('engine'), size: s('size'), ratio: s('ratio'), length: num(args.length), takes: num(args.takes),
        ...(settingsOf(args.settings) ? { settings: settingsOf(args.settings) } : {}) };
}
/** settings as an object {key: value} or a JSON string of one. */
function settingsOf(v: unknown): Record<string, unknown> | undefined {
    let o = v;
    if (typeof v === 'string' && v.trim()) { try { o = JSON.parse(v); } catch { return { [`(settings not readable as {key: value}: ${v})`]: true }; } }
    return o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length ? o as Record<string, unknown> : undefined;
}

export const fillMakeBox: ADTool = {
    key: 'fillMakeBox',
    area: 'project',
    label: 'Fill the Make box',
    description: 'Fill the Make box in the AD panel for the director (a make request → a filled Make card, instead of wiring cables step by step). '
        + 'Opens the box filled; NEVER presses Generate and spends nothing — the director checks it and presses Generate. '
        + 'mode video: target = a shot id (readTimeline), its exact name ("Shot C") or "new" for a new card; refs = Story Bible ids or exact names ("Maya"; an entry with no picture is refused); '
        + 'firstFrame / lastFrame = Bin picture ids (listBin); engine = an engine row id or its words (grayed engines are refused with what unlocks them); '
        + 'size = a RESOLUTION row (e.g. 1280×720); length in seconds (snapped to a length the engine makes, said once). '
        + 'mode picture: always a new picture card; refs, prompt, engine, size HD or 4K, ratio. takes 1–4. '
        + 'settings = the maker settings of the shown engine when it is a recipe on your GPU, by key ({"enhancePrompt":"off","cfg":3}; "maker" = back to the maker default) — the SAME choices as Properties → Maker settings, the card\'s Settings and setRecipeSetting; readMakeBox lists the keys, ranges and choices. '
        + 'Every id / name is checked first: a wrong, stale or ambiguous one is refused (with the names it could mean) before the box opens. Read it back any time with readMakeBox.',
    classification: 'reversible',
    params: [
        { id: 'mode', type: 'enum', options: ['video', 'picture'], required: true, description: 'Make · Video (on a shot) or Make · Picture (a new picture card).' },
        { id: 'target', type: 'string', description: 'Video: the shot id or its exact name ("Shot C"), or "new" for a new card. Picture: leave out.' },
        { id: 'refs', type: 'object', description: 'Story Bible entries for the reference slot, by id or exact name, e.g. ["c-maya","Rosie\'s Diner"]. Each needs a picture.' },
        { id: 'firstFrame', type: 'string', description: 'Video: a Bin picture id for the first frame.' },
        { id: 'lastFrame', type: 'string', description: 'Video: a Bin picture id for the last frame.' },
        { id: 'prompt', type: 'string', description: 'The words: what should happen / what the picture shows.' },
        { id: 'engine', type: 'string', description: 'An engine from the box\'s ENGINE list (row id or its words). Leave out to keep what the box shows.' },
        { id: 'size', type: 'string', description: 'Video: a RESOLUTION row (e.g. "1280×720"). Picture: "HD" or "4K".' },
        { id: 'ratio', type: 'string', description: 'The shape, e.g. "16:9", "9:16", "1:1".' },
        { id: 'length', type: 'number', description: 'Video: seconds (snapped to a length the engine makes).' },
        { id: 'takes', type: 'number', description: 'How many takes Generate will make, 1–4.' },
        { id: 'settings', type: 'object', description: 'Maker settings of the shown GPU recipe by key, e.g. {"enhancePrompt":"off","cfg":3}; "maker" = the maker default. A key the recipe lacks or a value outside its range is refused before anything is filled.' },
    ],
    run: async (args): Promise<ADToolResult> => {
        try {
            const m = await fill();
            const r = await m.fillMakeBox(fillArgsOf(args));
            if (!r.ok) return { ok: false, message: r.read ? `${r.error}\nThe box now:\n${m.makeBoxLines(r.read)}` : r.error, errorKind: r.kind };
            // The reply is built from the box's REAL state after the fill (what landed), never from the request.
            const lines = m.makeBoxLines(r.read);
            return {
                ok: true,
                say: [r.said, ...r.notes].join(' '),
                message: `${r.said}${r.notes.length ? ` ${r.notes.join(' ')}` : ''}\nThe box now (read back):\n${lines}\n`
                    + 'Generate was NOT pressed and nothing was spent. Tell the director in ONE plain line: "' + r.said + '"'
                    + (r.notes.length ? ` and say: ${r.notes.join(' ')}` : '') + (r.read.hold.length ? ` — and that Generate is held: ${r.read.hold.join(' ')}` : ''),
                data: { box: r.read, ...(r.before ? { before: r.before } : {}) },
            };
        } catch (e) {
            return { ok: false, message: `The Make box could not be filled: ${e instanceof Error ? e.message : String(e)}`, errorKind: 'tool-failed' };
        }
    },
};

export const readMakeBox: ADTool = {
    key: 'readMakeBox',
    area: 'project',
    reads: true,
    label: 'Read the Make box',
    description: 'Read the Make box as it is right now (open, or closed but keeping its fill — "back to chat" keeps it): mode, what it is making for (name + id), reference pictures, frames, prompt, engine, '
        + 'size (W×H, or "exact size shown after the first take"), length, takes, the maker Settings of a your-GPU recipe (key, now, maker default, range — the SAME rows as Properties), and anything holding Generate (e.g. a reference with no picture). Changes nothing. Free.',
    classification: 'reversible',
    params: [],
    run: async (): Promise<ADToolResult> => {
        try {
            const m = await fill();
            const read = await m.readMakeBox();
            return { ok: true, message: m.makeBoxLines(read), data: { box: read } };
        } catch (e) {
            return { ok: false, message: `Couldn't read the Make box: ${e instanceof Error ? e.message : String(e)}`, errorKind: 'tool-failed' };
        }
    },
};

/** fillMakeBox read-back: the box read AGAIN (its store + the shot + the canvas wiring), compared with the call. */
export const MAKE_BOX_READ_BACKS: Readonly<Record<string, Confirm>> = {
    fillMakeBox: async (args, r) => {
        const m = await fill();
        const b = await m.readMakeBox();
        const named = m.resolveFillNames(fillArgsOf(args)); // names → the same ids the fill used
        if (!named.ok) return no(named.error);
        const a = named.args;
        const miss: string[] = [];
        if (!b.open || b.mode !== a.mode) miss.push(`the box is ${b.open ? `on ${b.mode}` : 'closed'}, not ${a.mode}`);
        if (a.mode === 'video' && a.target && a.target !== 'new' && b.targetId !== a.target) miss.push(`it is making for ${b.targetName}, not the shot ${a.target}`);
        if (a.prompt != null && b.prompt !== a.prompt) miss.push('the prompt in the box is not the words asked');
        if (a.engine && (!b.engine || (b.engine.id !== a.engine && b.engine.label.toLowerCase() !== a.engine.trim().toLowerCase() && !a.engine.endsWith(b.engine.id)))) miss.push(`the engine is ${b.engine?.label ?? 'none'}`);
        if (a.takes != null && b.takes !== a.takes) miss.push(`takes is ${b.takes}`);
        const inBox = new Set(b.refs.map((r) => r.id));
        const gone = (a.refs ?? []).filter((id) => !inBox.has(id));
        if (gone.length) miss.push(`references not in the box: ${gone.join(', ')}`);
        // H-RT-14: nothing in the box that was neither asked nor already on the shot
        const before = (r.data as { before?: import('@/lib/make-box/make-fill').FillBefore } | undefined)?.before;
        if (a.mode === 'video' && before) { const x = m.unaskedInBox(b, before, a); if (x) miss.push(x); }
        // Maker settings: read again from the SAME saved choices (the box's settings rows), each asked key compared.
        if (a.settings) {
            if (!b.settings) miss.push(`the box shows no maker settings${b.settingsError ? ` (${b.settingsError})` : ''}`);
            else {
                const { recipeManifest } = await import('@/lib/maker-choices');
                const { parseSettingValue } = await import('./ad-maker-tools');
                const man = await recipeManifest(b.settings.recipe);
                for (const [k, v] of Object.entries(a.settings)) {
                    const row = b.settings.rows.find((x) => x.key === k);
                    const st = man.settings?.find((x) => x.key === k);
                    if (!row || !st) { miss.push(`setting ${k} is not in the box`); continue; }
                    const want = v == null || String(v).trim().toLowerCase() === 'maker' ? st.makerDefault : parseSettingValue(st, v);
                    if (row.value !== want) miss.push(`${row.label} reads ${row.words}`);
                }
            }
        }
        if (miss.length) return no(`the Make box does not hold what was asked: ${miss.join('; ')}`);
        return yes(`the Make box is open on ${b.mode} for ${b.targetName}${arg(args, 'prompt') ? ' with the asked words' : ''}${b.engine ? `, engine ${b.engine.label}` : ''}, ${b.refs.length} reference(s), ${b.takes} take(s); Generate not pressed`,
            b.hold.length ? `Generate is held: ${b.hold.join(' ')}` : undefined);
    },
};

/* ═══════════════════════════════════════════════════════════════
   ad-change-card — the AD fills a "Change it" card (owner GO 2026-12-09: "the AD fills the same card — one action,
   two doors"). setToolCard on a Change it card (Restyle, Reimagine, Replace Character, Relight, Replace Background,
   Edit Video, VFX) writes the SAME fields the card's own controls write (`toolParams`: preferredProvider, prompt,
   resolution, quality, the picture slot, `settings` = the picked engine's OWN rows — ModelSpec.cardSettings, the maker's
   field names, CHANGE-CARDS-SETTINGS 2026-12-09) and opens / closes its ⤢ Expand window (`expanded`). Every value is checked
   against what the card itself offers (change-card-facts — the card's own lists), and the reply is READ BACK from the
   card. Nothing runs, nothing is charged.
   ═══════════════════════════════════════════════════════════════ */
import type { ADToolResult } from './ad-types';
import type { ToolCardRunDeps } from './ad-tool-card-picks';

type Node = { id: string; type?: string; data?: Record<string, unknown> };
const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const norm = (v: string) => v.toLowerCase().replace(/[\s×x]+/g, '');

/** The Change it card a node is, or null (read off the manifest — change-card-facts isChangeTool). */
export async function changeToolOf(node: Node | undefined) {
    const key = s(node?.data?.toolKey);
    if (!key) return null;
    const { TOOL_BY_KEY } = await import('@/components/vpb/tool-manifest');
    const tool = TOOL_BY_KEY[key];
    if (!(tool && tool.inputMedia === 'video' && tool.gridJob === 'video-to-video' && tool.runState === 'byok')) return null;
    // change-it-polish-3: the card's SHOWN name (Day to Night, never "Relight") in every AD line + the Go-ahead
    const { changeCardName } = await import('@/components/vpb/change-card-facts');
    return { ...tool, label: changeCardName(tool.key, tool.label, node?.data?.toolParams as Record<string, unknown> | undefined) };
}

/** What the card shows now, in words (read back from its data — never the call's args). */
export async function changeCardShownWords(node: Node): Promise<string> {
    const tool = await changeToolOf(node);
    if (!tool) return 'not a Change it card';
    const p = (node.data?.toolParams ?? {}) as Record<string, unknown>;
    const [{ changeEngineRows, extraPictureSlot, engineHasDraft, engineSettings, engineName }, { browserTruthContext }, { cardSettingValueWords }] = await Promise.all([
        import('@/components/vpb/change-card-facts'), import('@/lib/studio-bridge/browser-truth'), import('@/lib/studio-bridge/card-settings')]);
    const eng = s(p.preferredProvider);
    const set = (p.settings ?? {}) as Record<string, unknown>;
    const own = eng ? engineSettings(eng) : [];
    const row = changeEngineRows(tool, browserTruthContext(), eng).find(r => r.id === eng);
    const slot = extraPictureSlot(tool.key, eng);
    // GUIDE FRAMES (owner GO 2026-12-09): the strip the PICKED model takes, read back from the card's own pins.
    const [{ guideFramesOf }, gf] = await Promise.all([import('@/lib/studio-bridge/grid'), import('@/lib/studio-bridge/guide-frames')]);
    const guide = eng ? guideFramesOf(eng) : undefined;
    const pins = gf.guidePinsOf(p.guidePins);
    const sizeOwn = own.find(f => f.kind === 'choice' && f.size);
    const stripKeys = gf.stripSettingKeys(guide);
    const blocked = gf.guideBlock(guide, pins, set, eng ? engineName(eng) : undefined);
    const source = await changeCardSourceLine(node);
    const bits = [
        ...(source ? [source] : []),
        `Model ${row ? `${row.label} · ${row.group}` : eng ? eng : 'not picked yet (the card starts on the best usable one)'}`,
        `words ${s(p.prompt) ? `“${s(p.prompt).slice(0, 120)}”` : '(none yet)'}`,
        `size ${sizeOwn ? `${cardSettingValueWords(sizeOwn, set[sizeOwn.key])} (the maker's own word — no pixel size published)` : s(p.resolution) || "the engine's own default"}`,
        `${gf.guideStripWords(guide, pins)}${guide?.kind === 'pinned' && gf.pinsForSpec(guide, pins).length ? ` at ${gf.pinsForSpec(guide, pins).map(x => `${x.at.toFixed(2)} s`).join(', ')}` : ''}${blocked ? ` — Make it is blocked: ${blocked}` : ''}`,
        ...(engineHasDraft(eng) ? [`quality ${p.quality === 'draft' ? 'Draft' : 'Final'}`] : []),
        ...(slot ? [`${slot.label} ${s(p[slot.id]) ? 'set' : 'empty'}`] : []),
        ...(own.length ? [`its own settings: ${own.filter(f => f !== sizeOwn && !stripKeys.includes(f.key)).map(f => `${f.label} (setting ${f.key}) ${f.kind === 'media'
            ? `${Array.isArray(set[f.key]) ? (set[f.key] as unknown[]).length : set[f.key] ? 1 : 0} of ${f.max}${f.required ? ', required' : ''}`
            : cardSettingValueWords(f, set[f.key])}`).join('; ')}`] : []),
        `the big window is ${node.data?.expanded === true ? 'OPEN' : 'closed'}`,
    ];
    return `${tool.label} card: ${bits.join(' · ')}`;
}

/** card-source-take-2: what the card SENDS, read off the card's own record — "Source: Shot 1A · Take 1 · 1472 × 624" (the
 *  SAME card-source-take pick Make it sends). null = no shot wired / the canvas not open (a loose clip card). */
export async function changeCardSourceLine(node: Node, getEdges?: ToolCardRunDeps['getEdges']): Promise<string | null> {
    const mh = await import('@/components/vpb/ltx/muybridge-handle');
    const edges = getEdges ?? mh.getToolCardRunDeps()?.getEdges;
    if (!edges) return null;
    const seg = await changeCardShot(node.id, { getEdges: edges });
    if (!seg) return null;
    const [{ cardSourceTake, sourceTakeWords }, { shotName }, { useSegments }] = await Promise.all([
        import('@/components/vpb/card-source-take'), import('./ad-plain-names'), import('@/stores/segment-store')]);
    const words = sourceTakeWords(cardSourceTake(seg.clipId ? mh.getClipKeyReader()?.(seg.clipId) : null, seg.id, node.data?.sourceTake));
    return words ? words.replace(/^Source: /, `Source: ${shotName(seg.id, useSegments.getState().segments)} · `) : null;
}

/** setToolCard on a Change it card. `args`: engine, prompt, size, quality, picture (a Bin picture by its name), expand. */
export async function setChangeCard(cardId: string, node: Node, args: Record<string, unknown>, deps: ToolCardRunDeps): Promise<ADToolResult> {
    const tool = (await changeToolOf(node))!;
    const [{ changeEngineRows, extraPictureSlot, engineHasDraft }, { browserTruthContext }, { changeCardSizes }] = await Promise.all([
        import('@/components/vpb/change-card-facts'), import('@/lib/studio-bridge/browser-truth'), import('@/components/vpb/run-modifier')]);
    const params = { ...((node.data?.toolParams ?? {}) as Record<string, unknown>) };
    const refuse = (m: string): ADToolResult => ({ ok: false, message: `${tool.label} card (card ${cardId}) not changed: ${m} Nothing was set.`, data: { cardId } });

    if (s(args.engine)) {
        const want = s(args.engine);
        const rows = changeEngineRows(tool, browserTruthContext(), s(params.preferredProvider));
        const row = rows.find(r => r.id === want) ?? rows.find(r => norm(r.label).startsWith(norm(want)));
        if (!row) return refuse(`"${want}" is not on this card's Model list — it offers: ${rows.filter(r => r.usable).map(r => `${r.label} (${r.id})`).join(', ') || 'nothing your keys reach'}.`);
        if (!row.usable) return refuse(`${row.label} can't run here: ${row.reason ?? 'not available with your keys'}.`);
        params.preferredProvider = row.id;
    }
    if (typeof args.prompt === 'string') params.prompt = args.prompt;
    const eng = s(params.preferredProvider);
    const { engineSettings: ownOf } = await import('@/components/vpb/change-card-facts');
    const sizeOwn = ownOf(eng).find(f => f.kind === 'choice' && f.size);
    if (s(args.size) && sizeOwn && sizeOwn.kind === 'choice') {
        // the maker's own size words (no pixel size published) — the SAME Size row the card draws
        const c = sizeOwn.choices.find(x => norm(String(x.value)) === norm(s(args.size)) || norm(x.label) === norm(s(args.size)));
        if (!c) return refuse(`this engine's sizes are ${sizeOwn.choices.map(x => x.label).join(', ')} (the maker's words) — say one of those.`);
        const next = { ...((params.settings ?? {}) as Record<string, unknown>) };
        if (c.value === sizeOwn.def) delete next[sizeOwn.key]; else next[sizeOwn.key] = c.value;
        params.settings = next;
    } else if (s(args.size)) {
        if (!eng) return refuse('pick the engine first (engine) — the sizes are the engine\'s own.');
        const sizes = await changeCardSizes(tool.key, { preferredProvider: eng, resolution: '' }, undefined, null);
        if (sizes.error) return refuse(sizes.error);
        const want = norm(s(args.size));
        const row = sizes.rows.find(r => r.setting === s(args.size) || norm(r.label).startsWith(want));
        if (!row) return refuse(`this engine makes: ${sizes.rows.map(r => r.label).join(', ')} — say one of those.`);
        params.resolution = row.setting;
    }
    if (s(args.quality)) {
        const q = s(args.quality).toLowerCase();
        if (!engineHasDraft(eng)) return refuse('this engine has no Draft / Final choice (only an engine with the maker\'s own draft and finish does).');
        if (q !== 'draft' && q !== 'final') return refuse('quality is Draft or Final.');
        params.quality = q;
    }
    if (s(args.picture)) {
        const slot = extraPictureSlot(tool.key, eng);
        if (!slot) return refuse('the picked engine takes no extra picture on this card.');
        const { useProjectStore } = await import('@/stores/project-store');
        const { binItemName } = await import('./ad-plain-names');
        const project = useProjectStore.getState().project;
        const pics = (project?.binAssets ?? []).filter(a => !/video|audio|sound|music/i.test(String(a.type)));
        const want = s(args.picture).toLowerCase();
        const hit = pics.find(a => a.mediaKey === s(args.picture)) ?? pics.find(a => binItemName(a).toLowerCase() === want);
        if (!hit) return refuse(`there is no Bin picture named "${s(args.picture)}" (listBin names them).`);
        params[slot.id] = hit.mediaKey;
    }
    if (args.settings !== undefined) {
        if (typeof args.settings !== 'object' || args.settings === null || Array.isArray(args.settings)) return refuse('settings is an object of setting → value, e.g. {"keep_audio": false}.');
        const [{ engineSettings }, { cardSettingRefusal }] = await Promise.all([import('@/components/vpb/change-card-facts'), import('@/lib/studio-bridge/card-settings')]);
        const own = eng ? engineSettings(eng) : [];
        if (!own.length) return refuse(eng ? 'the picked engine has no settings of its own on this card.' : 'pick the engine first (engine) — the settings are the engine\'s own.');
        const next = { ...((params.settings ?? {}) as Record<string, unknown>) };
        const [{ guideFramesOf }, { stripSettingKeys }] = await Promise.all([import('@/lib/studio-bridge/grid'), import('@/lib/studio-bridge/guide-frames')]);
        const strip = stripSettingKeys(guideFramesOf(eng)).filter(k => !/strength/.test(k));
        for (const [k, raw] of Object.entries(args.settings as Record<string, unknown>)) {
            const f = own.find(x => x.key === k);
            if (!f) return refuse(`"${k}" is not a setting of this engine. Its settings: ${own.map(x => x.key).join(', ')}.`);
            if (strip.includes(k)) return refuse(`"${k}" is the Start / End frame — set it with guideFrames (e.g. [{"at": "start", "picture": "<Bin name>"}]).`);
            let v: unknown = raw;
            if (raw === null || raw === '') { delete next[k]; continue; } // null = back to the maker's default
            if (f.kind === 'media') {
                // Bin items by name (or MediaKey), the same as the card's "+ Picture"
                const { useProjectStore } = await import('@/stores/project-store');
                const { binItemName } = await import('./ad-plain-names');
                const bin = (useProjectStore.getState().project?.binAssets ?? []).filter(a => f.media === 'image' ? !/video|audio|sound|music/i.test(String(a.type)) : new RegExp(f.media === 'video' ? 'video' : 'audio|sound|music', 'i').test(String(a.type)));
                const keys: string[] = [];
                for (const want of (Array.isArray(raw) ? raw : [raw]).map(x => s(x))) {
                    const hit = bin.find(a => a.mediaKey === want) ?? bin.find(a => binItemName(a).toLowerCase() === want.toLowerCase());
                    if (!hit) return refuse(`there is no Bin ${f.media === 'image' ? 'picture' : f.media === 'video' ? 'clip' : 'sound'} named "${want}" (listBin names them).`);
                    keys.push(hit.mediaKey);
                }
                v = keys;
            }
            const bad = cardSettingRefusal(tool.label, f, v);
            if (bad) return refuse(bad);
            next[k] = v;
        }
        params.settings = next;
    }
    if (args.guideFrames !== undefined) {
        // GUIDE FRAMES: the AD pins Bin pictures as the new looks (the SAME pins the strip writes; it can't grab a source
        // frame — that is the ⤢ window's "+ Add"). A list REPLACES the card's pins; [] clears them.
        const [{ guideFramesOf }, gf] = await Promise.all([import('@/lib/studio-bridge/grid'), import('@/lib/studio-bridge/guide-frames')]);
        const spec = eng ? guideFramesOf(eng) : undefined;
        if (!spec) return refuse(eng ? 'the picked engine takes no guide frames (its maker has no such field).' : 'pick the engine first (engine) — guide frames are the engine\'s own.');
        if (typeof args.guideFrames === 'string') {
            try { args = { ...args, guideFrames: JSON.parse(args.guideFrames) }; } catch { return refuse('guideFrames is a JSON list, e.g. [{"at": 1.2, "picture": "<Bin name>"}].'); }
        }
        if (!Array.isArray(args.guideFrames)) return refuse('guideFrames is a list like [{"at": 1.2, "picture": "<Bin name>"}] (seconds into the clip; "start" / "end" on a Start + End engine).');
        const max = spec.kind === 'pinned' ? spec.max : 2;
        if (args.guideFrames.length > max) return refuse(`this engine takes at most ${max} guide frames (the maker's limit).`);
        const { useProjectStore } = await import('@/stores/project-store');
        const { binItemName } = await import('./ad-plain-names');
        const pics = (useProjectStore.getState().project?.binAssets ?? []).filter(a => !/video|audio|sound|music/i.test(String(a.type)));
        const seconds = (await (await import('@/components/vpb/run-modifier')).changeCardSeconds(node.data as Record<string, unknown> | undefined)) ?? 0;
        const next: Array<{ id: string; at: number; lookKey: string; slot?: 'start' | 'end' }> = [];
        for (const raw of args.guideFrames as Array<Record<string, unknown>>) {
            const want = s(raw?.picture);
            const hit = pics.find(a => a.mediaKey === want) ?? pics.find(a => binItemName(a).toLowerCase() === want.toLowerCase());
            if (!hit) return refuse(`there is no Bin picture named "${want}" (listBin names them).`);
            const id = `ad-${Date.now().toString(36)}-${next.length}`;
            if (spec.kind === 'start-end') {
                const slot = s(raw?.at).toLowerCase();
                if (slot !== 'start' && slot !== 'end') return refuse('this engine takes a Start and an End frame only — say "at": "start" or "end".');
                next.push({ id, at: slot === 'start' ? 0 : seconds, lookKey: hit.mediaKey, slot });
            } else {
                const at = Number(raw?.at);
                if (!Number.isFinite(at) || at < 0 || (seconds > 0 && at > seconds)) return refuse(`"at" is seconds into the clip (0–${seconds ? seconds.toFixed(2) : 'its length'}), got ${JSON.stringify(raw?.at)}.`);
                if (next.some(x => Math.abs(x.at - at) < 0.001)) return refuse(`two guide frames at ${at} s — one per moment.`);
                next.push({ id, at, lookKey: hit.mediaKey });
            }
        }
        params.guidePins = next;
    }
    // card-source-take-2: "wire the card to Take N" — THE one action the card's Source pick calls (card-source-take wireCardTake)
    let sourceTake: import('@/components/vpb/card-source-take').CardTake | undefined;
    if (args.take !== undefined && args.take !== '') {
        const n = Number(String(args.take).replace(/^take\s*/i, ''));
        if (!Number.isInteger(n) || n < 1) return refuse(`take is a take number (1, 2, …), got ${JSON.stringify(args.take)}.`);
        const seg = await changeCardShot(cardId, deps);
        if (!seg) return refuse('no shot is wired into this card — wire the shot first (connectNodes), then pick its take.');
        const [{ wireCardTake }, { getClipKeyReader }] = await Promise.all([import('@/components/vpb/card-source-take'), import('@/components/vpb/ltx/muybridge-handle')]);
        const w = wireCardTake(seg.clipId ? getClipKeyReader()?.(seg.clipId) : null, seg.id, n);
        if ('error' in w) return refuse(w.error);
        sourceTake = w.sourceTake;
    }
    const expand = s(args.expand).toLowerCase();
    if (expand && expand !== 'open' && expand !== 'close') return refuse('expand is "open" or "close".');
    if (args.grabFrameAt !== undefined && args.grabFrameAt !== '') {
        // "+ Add": THE strip's grabber (registered by the strip in the ⤢ window) — the AD never grabs a frame its own way.
        const [{ guideFramesOf }, { getGuideFrameGrab }] = await Promise.all([import('@/lib/studio-bridge/grid'), import('@/components/vpb/ltx/muybridge-handle')]);
        const spec = eng ? guideFramesOf(eng) : undefined;
        if (!spec) return refuse(eng ? 'the picked engine takes no guide frames (its maker has no such field).' : 'pick the engine first (engine) — guide frames are the engine\'s own.');
        const raw = s(args.grabFrameAt).toLowerCase();
        const at = raw === 'start' || raw === 'end' ? raw : Number(args.grabFrameAt);
        if (spec.kind === 'start-end' && typeof at === 'number') return refuse('this engine takes a Start and an End frame only — grabFrameAt "start" or "end".');
        if (typeof at === 'number' && (!Number.isFinite(at) || at < 0)) return refuse(`grabFrameAt is seconds into the clip (or "start" / "end"), got ${JSON.stringify(args.grabFrameAt)}.`);
        deps.updateCardData(cardId, { expanded: true }); // "+ Add" lives in the ⤢ window
        let grab = getGuideFrameGrab();
        for (let i = 0; !grab && i < 15; i++) { await new Promise(r => setTimeout(r, 100)); grab = getGuideFrameGrab(); }
        if (!grab) return refuse(`the ⤢ window's "+ Add" is not handed to me in this version, so I can't grab the source frame at ${typeof at === 'number' ? `${at} s` : `the ${at}`}. The director presses "+ Add" there (the window is open now), or name a Bin picture as the look with guideFrames.`);
        const before = new Set(((((deps.getNodes().find((n: Node) => n.id === cardId)?.data?.toolParams ?? {}) as Record<string, unknown>).guidePins ?? []) as Array<{ id: string }>).map(p => p.id));
        const g = await grab(cardId, at);
        if (!g.ok) return refuse(`"+ Add" couldn't grab that frame: ${g.error}`);
        const pinsNow = (((deps.getNodes().find((n: Node) => n.id === cardId)?.data?.toolParams ?? {}) as Record<string, unknown>).guidePins ?? []) as Array<{ id: string; frameKey?: string }>;
        const added = pinsNow.find(p => !before.has(p.id) && p.frameKey);
        if (!added) return refuse('"+ Add" answered, but no new guide frame with its source frame is on the card — nothing to read back.');
        return { ok: true, message: `Grabbed the source frame (Bin ${added.frameKey}) and pinned it on the ${tool.label} card (card ${cardId}). It is still the original frame — Make it stays blocked until it gets a new look (Paint over it, a picture model, or a Bin picture via guideFrames). It now shows: ${await changeCardShownWords(deps.getNodes().find((n: Node) => n.id === cardId)!)}.`, data: { cardId, pinId: added.id, frameKey: added.frameKey } };
    }
    deps.updateCardData(cardId, { toolParams: params, ...(expand ? { expanded: expand === 'open' } : {}), ...(sourceTake ? { sourceTake } : {}) });
    // Read BACK from the card (never the call's own args).
    const now = deps.getNodes().find((n: Node) => n.id === cardId) as Node | undefined;
    if (!now) return { ok: false, message: `The ${tool.label} card (card ${cardId}) is gone from the canvas after the change — nothing to read back.`, data: { cardId } };
    const shown = await changeCardShownWords(now);
    // read back: the card's record IS the asked take (by id), never the call's word
    if (sourceTake && (now.data?.sourceTake as { key?: string } | undefined)?.key !== sourceTake.key) return { ok: false, message: `The ${tool.label} card (card ${cardId}) did not take the source take — it still sends: ${await changeCardSourceLine(now, deps.getEdges) ?? 'nothing'}.`, data: { cardId } };
    return { ok: true, message: `Set the ${tool.label} card (card ${cardId}) — not run, nothing charged. It now shows: ${shown}. Make it only when the director asks — then call makeToolCard (cardId ${cardId}): the app shows the Go-ahead card; never ask "go ahead?" in words.`, data: { cardId, shows: shown } };
}

/* ── AD-CHANGE-IT (owner 2026-12-09: "the AD might not know how to use these tools") — the rest of the card's buttons ── */

/** The clip menu's Change it row the AD named: a row (id / its menu words, e.g. "Day to Night") or a card's name ("Edit
 *  Video", "VFX") → the menu row that lands THAT card (its preset words left out: the director named the card, not the row). */
export async function changeRowFor(raw: unknown): Promise<{ tool: import('@/lib/clip-tools').ClipTool; card: string } | { error: string }> {
    const [{ CLIP_MENU_TOOLS }, { TOOL_BY_KEY }] = await Promise.all([import('@/lib/clip-tools'), import('@/components/vpb/tool-manifest')]);
    const rows = CLIP_MENU_TOOLS.filter(t => t.modifier);
    const want = norm(s(raw)).replace(/-/g, '');
    const card = (t: (typeof rows)[number]) => TOOL_BY_KEY[t.modifier!]?.label ?? t.modifier!;
    const hit = rows.find(t => norm(t.id).replace(/-/g, '') === want || norm(t.name) === want);
    if (hit) return { tool: hit, card: card(hit) };
    const byCard = rows.find(t => norm(card(t)) === want || norm(t.modifier!).replace(/-/g, '') === want);
    if (byCard) return { tool: { ...byCard, preset: undefined }, card: card(byCard) };
    return { error: `"${s(raw)}" is not a Change it row. The rows: ${rows.map(t => `${t.name} (${card(t)} card)`).join(', ')}; or a card's name: ${[...new Set(rows.map(card))].join(', ')}.` };
}

/** Why Make it is blocked on this card right now (the card's own rules: no model, a required picture, a guide frame with no
 *  new look), else null — checked BEFORE the Go-ahead card (never an ask for a no). */
export async function changeCardBlock(node: Node): Promise<string | null> {
    const tool = await changeToolOf(node);
    if (!tool) return null;
    const p = (node.data?.toolParams ?? {}) as Record<string, unknown>;
    const eng = s(p.preferredProvider);
    if (!eng || eng === 'auto') return `The ${tool.label} card (card ${node.id}) has no model picked yet — set one with setToolCard engine (the card has no "auto"). Nothing was spent.`;
    const [{ engineSettings, engineName }, { cardSettingsMissing }, { guideFramesOf }, { guideBlock, guidePinsOf }] = await Promise.all([
        import('@/components/vpb/change-card-facts'), import('@/lib/studio-bridge/card-settings'), import('@/lib/studio-bridge/grid'), import('@/lib/studio-bridge/guide-frames')]);
    const set = (p.settings ?? {}) as Record<string, unknown>;
    const why = cardSettingsMissing(engineSettings(eng), set) ?? guideBlock(guideFramesOf(eng), guidePinsOf(p.guidePins), set, engineName(eng));
    return why ? `Make it is blocked on the ${tool.label} card (card ${node.id}): ${why} Nothing was spent.` : null;
}

/** The shot a Change it card is wired to (its clip comes from that shot — identity by id), or null (a loose clip card). */
export async function changeCardShot(cardId: string, deps: Pick<ToolCardRunDeps, 'getEdges'>) {
    const e = deps.getEdges().find(x => x.target === cardId && x.source.startsWith('segment-'));
    if (!e) return null;
    const { useSegments } = await import('@/stores/segment-store');
    return useSegments.getState().segments.find(x => `segment-${x.id}` === e.source) ?? null;
}

/** makeToolCard on a Change it card (cloud engine) — the card's OWN Make it (the canvas's buildOnModifierRun through the
 *  picture-tool door, the values on the card), then READ BACK: the card's new result + the shot's new take. No new take id
 *  = no claim of a run. A your-GPU engine is run by runGpuTool (the SAME runner the card's Make it calls) — in the caller. */
export async function runChangeCard(cardId: string, node: Node, deps: ToolCardRunDeps): Promise<ADToolResult> {
    const tool = (await changeToolOf(node))!;
    const fail = (m: string): ADToolResult => ({ ok: false, message: m, data: { cardId } });
    const blocked = await changeCardBlock(node);
    if (blocked) return fail(blocked);
    const { getPictureToolDoor } = await import('@/components/vpb/ltx/muybridge-handle');
    const door = getPictureToolDoor();
    if (!door) return fail('The Muybridge canvas isn\'t open, so the card\'s Make it can\'t be pressed. Open the canvas first (openSection muybridge). Nothing was spent.');
    const p = { ...((node.data?.toolParams ?? {}) as Record<string, unknown>) };
    // the card sends only the PICKED engine's own params (MuybridgeModifierNode makeIt: `offEngine`) — the same here
    const maker = s(p.preferredProvider).split('|')[0];
    for (const q of tool.params ?? []) if (q.onlyFor && q.onlyFor !== maker) delete p[q.id];
    const shot = await changeCardShot(cardId, deps);
    const takesBefore = new Set((shot?.versions ?? []).map(v => v.id));
    const resultsBefore = (Array.isArray(node.data?.results) ? node.data!.results as string[] : []).length;
    const nodesBefore = new Set(deps.getNodes().map(n => n.id));
    const r = await door.run(cardId, p);
    // LTX-FIX (live 2026-12-10: the AD said the refusals happened "at the lab"): a run the app stopped before sending is
    // said as exactly that — never sent, $0 — so the reply can't place it at the maker.
    const err = r.error ?? 'no reason given';
    if (!r.ok) return fail(r.needsKey ? `${tool.label} needs your ${r.needsKey.provider} key (Settings → Keys). Nothing was made.`
        : /nothing was sent/i.test(err) ? `${tool.label} was refused by StoryTown BEFORE sending — nothing went to the maker, $0 spent. Say it that way (never "at the lab" / "the maker refused"). The reason: ${err}`
        : `${tool.label} didn't make it: ${err}`);
    // READ BACK (never the run's word): the card's results list and the shot's takes, by id.
    const now = door.read(cardId);
    const results = Array.isArray(now?.data.results) ? now!.data.results as string[] : [];
    const made = results.length > resultsBefore ? results[results.length - 1] : undefined;
    const { useSegments } = await import('@/stores/segment-store');
    const segNow = shot ? useSegments.getState().segments.find(x => x.id === shot.id) : undefined;
    const take = segNow?.versions?.find(v => !takesBefore.has(v.id) && (!made || v.mediaKey === made));
    if (!made && !take) return fail(`${tool.label}: Make it answered done, but no new result is on the card and no new take is on the shot — I can't say it was made. Look at the card.`);
    if (shot && !take) return fail(`${tool.label} made a clip (on the card as a result, ${made}), but no new take landed on the shot — say exactly that; the card shows the result.`);
    // take-no-switch: read back that the shot did NOT switch to the new take (the switch is the director's own action)
    if (take && segNow?.currentVersionId === take.id) return fail(`${tool.label} made a new take (take id ${take.id}), but the shot also SWITCHED to it — that should not happen. Say exactly that; the director can switch back with Take N in the clip menu.`);
    const { shotName } = await import('./ad-plain-names');
    // take-no-switch (owner 2026-12-10): the take is ADDED — the timeline keeps showing the take it showed.
    const where = segNow ? `a NEW TAKE on ${shotName(segNow.id, useSegments.getState().segments)} (take id ${take!.id}); the timeline still shows the take it showed` : 'a new clip next to the card (no shot wired — nothing on the timeline changed)';
    return {
        ok: true,
        // TAKE SHAPE FIT (owner GO 2026-12-10): the landing's own fit line (fitted to the shot / couldn't fit — kept), said as is.
        message: `Made the ${tool.label} card ${cardId}: ${where} — the new take is one click away (Take N in the clip menu) when the director wants it. Never switch the timeline's take yourself.${r.note ? ` Size: ${r.note} Say this size line to the director as written.` : ''}`,
        say: `Made it — ${where.replace(/ \(take id [^)]*\)/, '')}.${r.note ? ` ${r.note}` : ''}`,
        // take-shape-fit-2 (live "it also changed 6 other things you didn't ask for"): what the make ITSELF touches is asked —
        // the result card(s) it drops, the shot card, the shot's timeline clip (the new take + its measured
        // size / length). Named here so the before/after check counts them as the job.
        data: { cardId, kind: 'change', video: { mediaKey: take?.mediaKey ?? made }, ...(take ? { takeId: take.id, segmentId: segNow!.id, shotCardId: `segment-${segNow!.id}` } : {}),
            // take-no-switch: `takeClipId`, never `clipId` — the landing check reads a `clipId` claim as "the timeline clip
            // shows this" (live: "Shot 1A (on the timeline) is saved … 1152×704"); the clip's shown take did not change.
            ...(segNow?.clipId ? { takeClipId: segNow.clipId } : {}),
            resultCardIds: deps.getNodes().filter(n => n.id.startsWith(`mod-${cardId}-`) && !nodesBefore.has(n.id)).map(n => n.id) },
    };
}

/** The Go-ahead card's words for a Change it card's Make it (the price line is added by the gate, never here). */
export async function changeCardAskWords(node: Node): Promise<string> {
    const tool = await changeToolOf(node);
    if (!tool) return `Make card ${node.id}?`;
    // change-it-polish-3 (live 2026-12-10: Wan landed 784×480 = its card SENT the 1152×704 take, not Take 1): the Go-ahead
    // names the take each card sends, so a card wired to another take is seen before paying.
    const src = await changeCardSourceLine(node);
    return `Make the ${tool.label} card — ${await changeCardShownWords(node)}${src ? ` · ${src}` : ''}? It makes a NEW take (the original stays). A paid job.`;
}

/** change-it-polish-3 (live 2026-12-10: the AD left LTX 2.5 Shot Edit off a 5-card Go-ahead without a word): what a BATCH
 *  Go-ahead must also say — (1) every other Change it card on the same shots that is NOT in it, with why (blocked: the
 *  card's own reason; else "not in this Go-ahead"), (2) cards of one shot that send DIFFERENT takes. [] = nothing to add.
 *  The ask card and the run's reply both carry these lines, so the AD says them in the same turn. */
export async function batchChangeNotes(batch: string[], deps: Pick<ToolCardRunDeps, 'getNodes' | 'getEdges'>): Promise<string[]> {
    const nodes = deps.getNodes() as Node[];
    const shotOf = (id: string) => deps.getEdges().find(e => e.target === id && e.source.startsWith('segment-'))?.source;
    const inBatch = nodes.filter(n => batch.includes(n.id));
    const shots = new Set(inBatch.map(n => shotOf(n.id)).filter(Boolean));
    if (!shots.size) return [];
    const out: string[] = [];
    for (const n of nodes) {
        if (batch.includes(n.id) || !shots.has(shotOf(n.id)) || !(await changeToolOf(n))) continue;
        const why = await changeCardBlock(n);
        out.push(why ? `Held back — ${why}` : `Not in this Go-ahead: the ${(await changeToolOf(n))!.label} card (card ${n.id}) on the same shot — ready, but not asked for.`);
    }
    const byShot = new Map<string, string[]>();
    for (const n of inBatch) {
        const line = await changeCardSourceLine(n, deps.getEdges);
        if (!line || !(await changeToolOf(n))) continue;
        byShot.set(shotOf(n.id)!, [...(byShot.get(shotOf(n.id)!) ?? []), `card ${n.id} ${line.replace(/^Source: /, '')}`]);
    }
    for (const lines of byShot.values()) {
        if (new Set(lines.map(l => l.replace(/^card \S+ /, ''))).size > 1) out.push(`⚠ These cards send DIFFERENT takes: ${lines.join('; ')} — wire them with setToolCard take if that is not what the director asked.`);
    }
    return out;
}

/* Turns the live app's changes into record entries (spec §10). Reads Write, Visualize and the Bible from the
   project and the screenplay; touches no store and adds no new tracking: it compares each item, by id, with how it
   looked last time. Loading or opening a project is never a decision (only real edits move `updatedAt`).
   Small edits are grouped: one entry per item per 60 s pause. Picks, keeps, rejects and imports are written at once. */

import type { CommitKind } from '../commit.ts';
import type { Actor, Weight } from '../types.ts';
import type { AppRef, RecordInput } from './keeper.ts';
import { isShotKept } from '../../shot-kept.ts';

export const GROUP_PAUSE_MS = 60_000;

type Obj = Record<string, unknown>;

export interface ProjectLike {
    id: string;
    updatedAt?: number;
    name?: string;
    logline?: string;
    storyVision?: string;
    storyWorld?: string;
    scenes?: Obj[];
    shotRows?: Obj[];
    bibleEntities?: Obj[];
    binAssets?: Obj[];
}

/* Fields that change by themselves (renders, syncing, timestamps) — not the creator's decision. */
const SHOT_SKIP = new Set(['updatedAt', 'createdAt', 'imageHistory', 'activeImageVersion', 'audioHistory', 'activeAudioVersion',
    'imageUrl', 'videoUrl', 'media', 'status', 'order', 'resolvedRefs', 'sequence', 'meta', 'lastSyncedRevision',
    'syncedSceneRevision', 'generatedAt', 'staleSince', 'stale', 'driftReason', 'grammarLock']);
const SCENE_SKIP = new Set(['updatedAt', 'createdAt', 'revision', 'compiledContentHash', 'media', 'order']);
const BIBLE_SKIP = new Set(['updatedAt', 'createdAt', 'order']);

function stable(value: unknown, skip?: Set<string>): string {
    const seen = new WeakSet<object>();
    const walk = (v: unknown, top: boolean): unknown => {
        if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
        if (seen.has(v as object)) return '[cycle]';
        seen.add(v as object);
        if (Array.isArray(v)) return v.map(x => walk(x, false));
        const out: Obj = {};
        for (const k of Object.keys(v as Obj).sort()) {
            if (top && skip?.has(k)) continue;
            if (/(At|Hash|Revision)$/.test(k) && top) continue;
            out[k] = walk((v as Obj)[k], false);
        }
        return out;
    };
    return JSON.stringify(walk(value, true)) ?? '';
}

interface Baseline {
    projectId: string;
    updatedAt: number | undefined;
    meta: string;
    scenes: Map<string, string>;
    shots: Map<string, { sig: string; prompt: string; takes: string[]; active: number | undefined; kept: boolean; sceneId: unknown }>;
    order: Map<string, string>;
    bible: Map<string, string>;
    bin: Set<string>;
    script: { key: string; modifiedAt: number; text: string } | null;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const takeKey = (t: unknown) => { const o = (t ?? {}) as Obj; return `${o.generatedAt ?? ''}|${str(o.url).slice(0, 200)}`; };

function snapshot(p: ProjectLike): Omit<Baseline, 'script'> {
    const shots: Baseline['shots'] = new Map();
    const order = new Map<string, string[]>();
    for (const s of p.shotRows ?? []) {
        const id = str(s.id);
        if (!id) continue;
        shots.set(id, {
            sig: stable(s, SHOT_SKIP), prompt: str(s.prompt),
            takes: ((s.imageHistory as unknown[]) ?? []).map(takeKey),
            active: s.activeImageVersion as number | undefined, kept: isShotKept(s as Parameters<typeof isShotKept>[0]), sceneId: s.sceneId,
        });
        const sc = str(s.sceneId);
        if (!order.has(sc)) order.set(sc, []);
        order.get(sc)!.push(`${Number(s.order) || 0}:${id}`);
    }
    return {
        projectId: p.id,
        updatedAt: p.updatedAt,
        meta: stable({ name: p.name, logline: p.logline, storyVision: p.storyVision, storyWorld: p.storyWorld }),
        scenes: new Map((p.scenes ?? []).map(s => [str(s.id), stable(s, SCENE_SKIP)])),
        shots,
        order: new Map([...order].map(([k, v]) => [k, v.sort((a, b) => parseInt(a) - parseInt(b)).map(x => x.split(':')[1]).join(',')])),
        bible: new Map((p.bibleEntities ?? []).map(b => [str(b.id), stable(b, BIBLE_SKIP)])),
        bin: new Set((p.binAssets ?? []).map(a => str(a.id))),
    };
}

/* ── Muybridge (the timeline + its shot cards): `project.muybridgeCut` = { cut: ltx-persist Saved, segments } ── */

/** What Muybridge keeps in the project. Only `cut.project.timelines/assets` and `segments` are read. */
export interface MuybridgeLike { cut?: unknown; segments?: unknown[] }

interface MbClip { tl: string; track: string; asset: string; take: string; start: number; dur: number; trimStart: number; trimEnd: number; speed: number; look: string }
interface MbBase {
    projectId: string;
    clips: Map<string, MbClip>;
    timelines: Set<string>;
    /** asset id → its takes' keys (createdAt|path) */
    takes: Map<string, string[]>;
    shots: Map<string, { prompt: string; sig: string; linked: boolean }>;
}

/* Clip fields a choice of the creator's lives in (everything else = geometry, identity or live flags like isRegenerating). */
const CLIP_LOOK = ['reversed', 'muted', 'volume', 'flipH', 'flipV', 'opacity', 'transitionIn', 'transitionOut',
    'colorCorrection', 'effects', 'letterbox', 'textStyle', 'colorLabel'] as const;
const CLIP_DEFAULTS: Obj = { reversed: false, muted: false, volume: 100, flipH: false, flipV: false, opacity: 100 };
/* Shot-card fields that change by themselves (runs, saves, versions, links to the clip). */
const SEG_SKIP = new Set(['id', 'prompt', 'mentions', 'status', 'error', 'mediaWarning', 'clipId', 'versions', 'currentVersionId',
    'pendingJob', 'unsavedTake', 'migratedVideoKey', 'migratedPosterKey', 'groupId', 'updatedAt', 'createdAt']);
/* A shot card on the timeline follows its clip: the clip's own entry records the move/trim. */
const SEG_GEOMETRY = ['timelineId', 'trackId', 'start', 'duration'];
const EPS = 1e-3;
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
/* A take is known by its own creation time. NOT its path: the saved cut stores paths stripped ("" — the vault key lives
   in takeKeys) while the editor's opened copy holds the resolved URL, so a path in the key made every reload record
   one false take_added per clip (live, 2026-11-09). Path only when a take has no time. */
const mbTakeKey = (t: Obj) => (num(t.createdAt) > 0 ? String(num(t.createdAt)) : `path:${str(t.path).slice(0, 200)}`);

function mbSnapshot(projectId: string, mc: MuybridgeLike | null | undefined): MbBase {
    const out: MbBase = { projectId, clips: new Map(), timelines: new Set(), takes: new Map(), shots: new Map() };
    const proj = ((mc?.cut as Obj | null)?.project ?? {}) as Obj;
    const assets = new Map(((proj.assets as Obj[]) ?? []).map(a => [str(a.id), a]));
    for (const [id, a] of assets) if (id) out.takes.set(id, ((a.takes as Obj[]) ?? []).map(mbTakeKey));
    for (const t of (proj.timelines as Obj[]) ?? []) {
        const tl = str(t.id);
        if (!tl) continue;
        out.timelines.add(tl);
        const tracks = (t.tracks as Obj[]) ?? [];
        for (const c of (t.clips as Obj[]) ?? []) {
            const id = str(c.id);
            if (!id) continue;
            const assetId = str(c.assetId);
            const a = (assets.get(assetId) ?? c.asset ?? {}) as Obj;
            const takes = (a.takes as Obj[]) ?? [];
            const take = takes[num(c.takeIndex, num(a.activeTakeIndex))];
            const look: Obj = {};
            for (const k of CLIP_LOOK) look[k] = c[k] ?? CLIP_DEFAULTS[k] ?? null;
            out.clips.set(id, {
                tl, track: str(tracks[num(c.trackIndex, -1)]?.id), asset: assetId,
                take: take ? `${assetId}@${num(take.createdAt)}` : assetId,
                start: num(c.startTime), dur: num(c.duration), trimStart: num(c.trimStart), trimEnd: num(c.trimEnd),
                speed: num(c.speed, 1), look: stable(look),
            });
        }
    }
    for (const s of ((mc?.segments ?? []) as Obj[])) {
        const id = str(s.id);
        if (!id) continue;
        const skip = s.clipId ? new Set([...SEG_SKIP, ...SEG_GEOMETRY]) : SEG_SKIP;
        out.shots.set(id, { prompt: str(s.prompt), sig: stable(s, skip), linked: !!s.clipId });
    }
    return out;
}

interface Pending { projectId: string; input: RecordInput; by: Actor; cause: number | null; last: number }

export interface CaptureDeps {
    record: (projectId: string, input: RecordInput) => Promise<{ seq: number } | null>;
    now?: () => number;
    actor?: () => Actor;
    /** The request this change answers, in `projectId`'s own chain (KR-1: never a seq from another project). */
    cause?: (projectId: string) => number | null;
}

/** One per tab. `projectChanged` / `scriptChanged` are fed by the app hook; `flush` writes pending groups. */
export class Capture {
    private base: Baseline | null = null;
    private mb: MbBase | null = null;
    private mbSeen: unknown = undefined;
    private pending = new Map<string, Pending>();
    constructor(private deps: CaptureDeps) {}

    private now() { return this.deps.now ? this.deps.now() : Date.now(); }
    private actor(): Actor { return this.deps.actor ? this.deps.actor() : 'you'; }
    private cause(projectId: string): number | null { return this.deps.cause ? this.deps.cause(projectId) : null; }

    private emit(projectId: string, input: RecordInput): void {
        void this.deps.record(projectId, { ...input, by: this.actor(), cause: input.cause ?? this.cause(projectId) });
    }
    private group(projectId: string, key: string, input: RecordInput): void {
        const g = this.pending.get(key);
        const by = this.actor();
        if (g && g.by !== by) this.flushKey(key);
        const cur = this.pending.get(key);
        if (cur) { cur.input = input; cur.last = this.now(); }
        else this.pending.set(key, { projectId, input, by, cause: this.cause(projectId), last: this.now() });
    }
    private flushKey(key: string): void {
        const g = this.pending.get(key);
        if (!g) return;
        this.pending.delete(key);
        void this.deps.record(g.projectId, { ...g.input, by: g.by, cause: g.input.cause ?? g.cause });
    }

    /** Writes groups idle for 60 s (or all, with force). Call on a timer, on project switch, before a seal. */
    flush(force = false): void {
        const t = this.now();
        for (const [k, g] of [...this.pending]) if (force || t - g.last >= GROUP_PAUSE_MS) this.flushKey(k);
    }
    hasPending(): boolean { return this.pending.size > 0; }

    /** Compare the project with last time. A new project / a load only sets the baseline. */
    projectChanged(p: ProjectLike | null): void {
        if (!p) return;
        const script = this.base?.projectId === p.id ? this.base.script : null;
        if (!this.base || this.base.projectId !== p.id) {
            this.flush(true);
            this.base = { ...snapshot(p), script };
            return;
        }
        const prev = this.base;
        const next = snapshot(p);
        this.base = { ...next, script };
        if (prev.updatedAt === next.updatedAt) return; // housekeeping (hydrate, relink): not an edit
        const pid = p.id;
        const fp = (kind: CommitKind, value: string) => ({ kind, value });
        const shotRef = (id: string, s?: Obj): AppRef => s ? { role: 'shot', id, content: fp('text', `${str(s.action)}\n${str(s.prompt)}`) } : { role: 'shot', id };
        const shotObj = (id: string) => (p.shotRows ?? []).find(s => s.id === id);

        if (prev.meta !== next.meta) {
            this.group(pid, 'meta', { type: 'write.story_changed', w: 'edit', refs: [{ role: 'story', content: fp('text', next.meta) }] });
        }
        for (const [id, sig] of next.scenes) {
            if (prev.scenes.get(id) !== sig) this.group(pid, `scene:${id}`, { type: 'visualize.scene_changed', w: 'edit', refs: [{ role: 'scene', id, content: fp('text', sig) }] });
        }
        for (const id of prev.scenes.keys()) if (!next.scenes.has(id)) this.emit(pid, { type: 'visualize.scene_deleted', w: 'edit', refs: [{ role: 'scene', id }] });

        for (const [id, s] of next.shots) {
            const was = prev.shots.get(id);
            const obj = shotObj(id);
            if (!was) {
                this.emit(pid, { type: 'visualize.shot_added', w: 'edit', refs: [shotRef(id, obj)] });
                continue;
            }
            if (was.prompt !== s.prompt) {
                this.group(pid, `prompt:${id}`, { type: 'direct.prompt_changed', w: 'choice', refs: [{ role: 'shot', id, content: fp('text', s.prompt) }] });
            } else if (was.sig !== s.sig) {
                this.group(pid, `shot:${id}`, { type: 'visualize.shot_changed', w: 'edit', refs: [shotRef(id, obj)] });
            }
            const gone = was.takes.filter(k => !s.takes.includes(k));
            const added = s.takes.filter(k => !was.takes.includes(k));
            for (const k of added) {
                const take = ((obj?.imageHistory as Obj[]) ?? []).find(t => takeKey(t) === k) ?? {};
                const recipe = (take.recipe ?? {}) as Obj;
                const model = str(recipe.model) || str(recipe.modelId) || str(recipe.engine);
                this.emit(pid, {
                    type: 'visualize.take_added', w: 'edit',
                    refs: [{ role: 'shot', id }, { role: 'take', id: `${id}#${take.generatedAt ?? ''}`, content: fp('text', str(take.url)) }],
                    provider: take.provider ? { name: str(take.provider).slice(0, 64), model: (model || str(take.provider)).slice(0, 128) } : null,
                });
            }
            for (const k of gone) this.emit(pid, { type: 'direct.rejected', w: 'choice', refs: [{ role: 'shot', id }, { role: 'take', id: `${id}#${k.split('|')[0]}` }] });
            if (was.active !== s.active && s.active !== undefined && !added.length) {
                const take = ((obj?.imageHistory as Obj[]) ?? [])[s.active as number];
                this.emit(pid, { type: 'direct.take_chosen', w: 'big', refs: [{ role: 'shot', id }, { role: 'take', id: `${id}#${take?.generatedAt ?? s.active}` }] });
            }
            // storyboard-cleanup: Keep selected = the approval (an old approved status still counts)
            if (!was.kept && s.kept) this.emit(pid, { type: 'direct.kept', w: 'choice', refs: [{ role: 'shot', id }] });
        }
        for (const id of prev.shots.keys()) if (!next.shots.has(id)) this.emit(pid, { type: 'visualize.shot_deleted', w: 'edit', refs: [{ role: 'shot', id }] });
        for (const [scene, ord] of next.order) {
            const was = prev.order.get(scene);
            if (was !== undefined && was !== ord && was.split(',').sort().join() === ord.split(',').sort().join()) {
                this.group(pid, `order:${scene}`, { type: 'visualize.shots_reordered', w: 'edit', refs: [{ role: 'scene', id: scene }] });
            }
        }
        for (const [id, sig] of next.bible) {
            const b = (p.bibleEntities ?? []).find(e => e.id === id) ?? {};
            const ref: AppRef = { role: str(b.type) || 'bible', id, content: fp('text', sig) };
            if (!prev.bible.has(id)) this.emit(pid, { type: 'bible.added', w: 'edit', refs: [ref] });
            else if (prev.bible.get(id) !== sig) this.group(pid, `bible:${id}`, { type: 'bible.changed', w: 'edit', refs: [ref] });
        }
        for (const id of prev.bible.keys()) if (!next.bible.has(id)) this.emit(pid, { type: 'bible.deleted', w: 'edit', refs: [{ role: 'bible', id }] });
        for (const a of p.binAssets ?? []) {
            const id = str(a.id);
            if (!id || prev.bin.has(id)) continue;
            const lineage = (a.lineage ?? {}) as Obj;
            if (lineage.recipe || lineage.modifier || lineage.sourceAssetId) continue; // made here: its AI result is recorded by the AI receipt
            const hash = str(a.contentHash);
            this.emit(pid, { type: 'media.imported', w: 'edit', refs: [{ role: 'media', id, content: hash ? fp('hash', hash) : fp('text', str(a.mediaKey)) }] });
        }
    }

    /** Muybridge opened a timeline: what it opened (the editor's project + the shot cards it loaded) is the
     *  baseline. Opening — after a cloud restore, an earlier-save pick reloads separately — is never a decision. */
    muybridgeOpened(projectId: string, opened: MuybridgeLike, current?: unknown): void {
        this.mb = mbSnapshot(projectId, opened);
        this.mbSeen = current; // the project's (maybe older) copy must not replace what the editor opened
    }

    /** The Muybridge cut + shot cards (`project.muybridgeCut`). Has its OWN load rule, because Muybridge saves don't
     *  move `project.updatedAt`: only a write by this tab's editor / shot list (`own`) is compared; first sight of a
     *  project, a project switch and anything else that replaced the cut (cloud pull, a load) only set the baseline. */
    muybridgeChanged(projectId: string, mc: MuybridgeLike | null | undefined, own: boolean): void {
        if (this.mb?.projectId === projectId && mc === this.mbSeen) return; // nothing new (runs on every project change)
        this.mbSeen = mc;
        const prev = this.mb;
        const next = mbSnapshot(projectId, mc);
        this.mb = next;
        if (!prev || prev.projectId !== projectId || !own) return;
        const pid = projectId;
        const clipRef = (id: string, c: MbClip): AppRef => ({ role: 'clip', id, content: { kind: 'text', value: `${c.asset}|${c.take}` } });

        for (const id of next.timelines) if (!prev.timelines.has(id)) this.emit(pid, { type: 'muybridge.timeline_added', w: 'edit', refs: [{ role: 'timeline', id }] });
        for (const id of prev.timelines) if (!next.timelines.has(id)) this.emit(pid, { type: 'muybridge.timeline_removed', w: 'edit', refs: [{ role: 'timeline', id }] });

        // Takes: a new take on media that was already here = a re-make or a tool run (Upscale, Grade, Matte, Merge…).
        const assetsNow = new Map((((((mc?.cut as Obj | null)?.project ?? {}) as Obj).assets as Obj[]) ?? []).map(a => [str(a.id), a]));
        const newTakes = new Set<string>();
        for (const [asset, keys] of next.takes) {
            const was = prev.takes.get(asset);
            if (!was) continue;
            for (const k of keys) {
                if (was.includes(k)) continue;
                const take = (((assetsNow.get(asset)?.takes as Obj[]) ?? []).find(t => mbTakeKey(t) === k) ?? {}) as Obj;
                const engine = str(((take.settings ?? {}) as Obj).Model);
                const tid = `${asset}@${num(take.createdAt)}`;
                newTakes.add(tid);
                this.emit(pid, {
                    type: 'muybridge.take_added', w: 'edit',
                    refs: [{ role: 'media', id: asset }, { role: 'take', id: tid, content: { kind: 'text', value: str(take.path) } }],
                    provider: engine ? { name: engine.slice(0, 64), model: engine.slice(0, 128) } : null,
                });
            }
        }

        // Clips, by id. A new clip that is the tail of an old one (same media + take + track, starts where the old one
        // now ends, ends where the old one used to end) is a split, not an add.
        const splitFrom = new Set<string>();
        for (const [id, c] of next.clips) {
            if (prev.clips.has(id) || !prev.timelines.has(c.tl)) continue; // a whole new timeline is one entry
            const src = [...next.clips].find(([oid, o]) => {
                const was = prev.clips.get(oid);
                return was && !splitFrom.has(oid) && o.tl === c.tl && o.track === c.track && o.asset === c.asset && o.take === c.take
                    && Math.abs(o.start + o.dur - c.start) < EPS && Math.abs(was.start + was.dur - (c.start + c.dur)) < EPS;
            });
            if (src) {
                splitFrom.add(src[0]);
                this.emit(pid, { type: 'muybridge.clip_split', w: 'edit', refs: [{ role: 'clip', id: src[0] }, clipRef(id, c)] });
            } else this.emit(pid, { type: 'muybridge.clip_added', w: 'edit', refs: [clipRef(id, c)] });
        }
        for (const [id, c] of prev.clips) {
            if (!next.clips.has(id) && next.timelines.has(c.tl)) this.emit(pid, { type: 'muybridge.clip_removed', w: 'edit', refs: [clipRef(id, c)] });
        }
        for (const [id, c] of next.clips) {
            const was = prev.clips.get(id);
            if (!was || splitFrom.has(id)) continue;
            const ref = [{ role: 'clip', id }];
            const sped = Math.abs(was.speed - c.speed) > EPS;
            if (sped || was.look !== c.look) this.group(pid, `mbclip:${id}`, { type: 'muybridge.clip_changed', w: 'edit', refs: ref });
            const trimmedIn = Math.abs(was.trimStart - c.trimStart) > EPS;
            if (trimmedIn || Math.abs(was.trimEnd - c.trimEnd) > EPS || (!sped && Math.abs(was.dur - c.dur) > EPS)) {
                this.group(pid, `mbtrim:${id}`, { type: 'muybridge.clip_trimmed', w: 'edit', refs: ref });
            }
            if (was.tl !== c.tl || was.track !== c.track || (!trimmedIn && Math.abs(was.start - c.start) > EPS)) {
                this.group(pid, `mbmove:${id}`, { type: 'muybridge.clip_moved', w: 'edit', refs: ref });
            }
            if (was.take !== c.take && !newTakes.has(c.take)) {
                this.emit(pid, { type: 'muybridge.take_chosen', w: 'big', refs: [{ role: 'clip', id }, { role: 'take', id: c.take }] });
            }
        }

        // Shot cards.
        for (const [id, s] of next.shots) {
            const was = prev.shots.get(id);
            if (!was) {
                this.emit(pid, { type: 'muybridge.shot_added', w: 'edit', refs: [{ role: 'shot', id, content: { kind: 'text', value: s.prompt } }] });
                continue;
            }
            if (was.prompt !== s.prompt) this.group(pid, `mbprompt:${id}`, { type: 'muybridge.shot_prompt_changed', w: 'choice', refs: [{ role: 'shot', id, content: { kind: 'text', value: s.prompt } }] });
            // A card that just got (or lost) its clip changes which fields count, not a decision: compare like with like.
            if (was.sig !== s.sig && was.linked === s.linked) {
                this.group(pid, `mbshot:${id}`, { type: 'muybridge.shot_changed', w: 'edit', refs: [{ role: 'shot', id, content: { kind: 'text', value: s.sig } }] });
            }
        }
        for (const id of prev.shots.keys()) if (!next.shots.has(id)) this.emit(pid, { type: 'muybridge.shot_removed', w: 'edit', refs: [{ role: 'shot', id }] });
    }

    /** The screenplay: one `write.script_saved` per 60 s pause. A load (older or equal time) only sets the baseline. */
    scriptChanged(projectId: string | null | undefined, doc: { conceptId?: unknown; lastModifiedAt?: number; lines?: { text?: string }[] } | null): void {
        if (!projectId || !doc || !this.base || this.base.projectId !== projectId) return;
        const key = `${projectId}:${String(doc.conceptId ?? '')}`;
        const text = (doc.lines ?? []).map(l => l.text ?? '').join('\n');
        const modifiedAt = doc.lastModifiedAt ?? 0;
        const was = this.base.script;
        this.base.script = { key, modifiedAt, text };
        if (!was || was.key !== key || modifiedAt <= was.modifiedAt || text === was.text) return;
        this.group(projectId, `script:${key}`, { type: 'write.script_saved', w: 'big', refs: [{ role: 'script', id: String(doc.conceptId ?? 'script'), content: { kind: 'text', value: text } }] });
    }

    /** A message the creator typed to the AD. Written at once; its seq links the AD's actions to it. */
    async askedAd(projectId: string, message: string): Promise<number | null> {
        const r = await this.deps.record(projectId, { type: 'ai.asked', w: 'choice', by: 'you', refs: [{ role: 'message', content: { kind: 'text', value: message } }] });
        return r ? r.seq : null;
    }

    /** One AI result (any maker, any kind) — from the usage line every AI response carries. */
    aiReceived(projectId: string, u: { channel?: string; provider?: string; model?: string; generationId?: string | null }): void {
        if (!u.provider) return;
        this.emit(projectId, {
            type: 'ai.received', w: 'edit',
            refs: [{ role: u.channel || 'ai' }],
            provider: { name: u.provider.slice(0, 64), model: (u.model || u.provider).slice(0, 128), generationId: u.generationId ?? null },
        });
    }
}

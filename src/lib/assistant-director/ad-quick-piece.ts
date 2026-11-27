/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the QUICK PIECE storyboard
   ───────────────────────────────────────────────────────────────
   the owner, 2026-10-15: "the only moment the AD creates shots directly is a
   short project — a 30-second silly little thing — where the person just wants
   to use the image and Muybridge tools. Writing a whole screenplay makes no
   sense there. The AD writes the storyboard, and each shot needs its prompt."

   So: NO screenplay → after a few questions → one scene of shots, each with a
   ready-to-shoot picture prompt (who/where/look baked in, so every shot holds
   the same faces and place) plus framing, camera move and seconds.

   Guard rails:
   • never on a project that has a screenplay (that one is the source — the
     Writer's Room breaks it down);
   • short pieces only (≤ 16 shots, ≤ 2 minutes);
   • every shot must carry a real picture prompt, or nothing is built;
   • adds after any existing scenes; reuses Bible names; asks first.
   ═══════════════════════════════════════════════════════════════ */

import { findEntryByName } from '@/lib/entity-name-key';
import * as bibleActions from '@/lib/bible-actions';
import type { ADTool } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { ensureStoryConcept, dropBlankBibleCard } from '@/lib/ensure-story-concept';
import type { BibleEntity, Framing, Movement } from '@/lib/schema';
import { ALL_FRAMINGS, parseLineSize, framingOfSize } from '@/lib/coverage/lining';
import { storyCards, isStoryCard } from './ad-bible-tools';

export const QUICK_MAX_SHOTS = 16;
export const QUICK_MAX_SECONDS = 120;

interface QuickShot {
    action: string;
    prompt: string;
    framing?: string;
    movement?: string;
    seconds?: number;
    voiceover?: string;
    dialogue?: string;
    characters?: string[];
    location?: string;
    props?: string[];
}
interface QuickEntity { name: string; description?: string }
export interface QuickPlan {
    title: string;
    idea?: string;
    look?: string;
    shots: QuickShot[];
    characters?: QuickEntity[];
    locations?: QuickEntity[];
    props?: QuickEntity[];
    /** The director chose to lay out shots before every Bible card has its picture. */
    withoutBiblePictures?: boolean;
}

/** C15: every saved size, from THE size table. */
const FRAMINGS: readonly Framing[] = ALL_FRAMINGS;
const MOVES: Movement[] = ['static', 'push-in', 'pull-out', 'pan', 'tilt', 'tracking', 'handheld', 'crane', 'dolly', 'whip-pan', 'zoom'];

/** Free words ("close up", "wide") → the app's framing. */
export function toFraming(raw?: string): Framing {
    const f = (raw ?? '').toLowerCase().trim();
    const exact = FRAMINGS.find((x) => x.toLowerCase() === f);
    if (exact) return exact;
    const named = parseLineSize(f);
    if (named) return framingOfSize(named);
    if (/extreme|ecu/.test(f)) return 'ECU';
    if (/medium close|mcu/.test(f)) return 'MCU';
    if (/close|\bcu\b/.test(f)) return 'CU';
    if (/medium|mid|\bms\b/.test(f)) return 'MS';
    if (/wide|establish|aerial|\bws\b/.test(f)) return 'WS';
    return 'MS';
}

/** Free words ("slow push in", "handheld") → the app's camera move. */
export function toMovement(raw?: string): Movement {
    const m = (raw ?? '').toLowerCase().trim().replace(/\s+/g, '-');
    const exact = MOVES.find((x) => x === m);
    if (exact) return exact;
    if (/push|in$/.test(m)) return 'push-in';
    if (/pull|back|out$/.test(m)) return 'pull-out';
    if (/whip/.test(m)) return 'whip-pan';
    if (/pan/.test(m)) return 'pan';
    if (/tilt/.test(m)) return 'tilt';
    if (/track|follow/.test(m)) return 'tracking';
    if (/hand/.test(m)) return 'handheld';
    if (/crane|jib/.test(m)) return 'crane';
    if (/dolly/.test(m)) return 'dolly';
    if (/zoom/.test(m)) return 'zoom';
    return 'static';
}

const secs = (s: QuickShot) => Math.min(Math.max(Number(s.seconds) || 3, 1), 15);

/** Validate the plan. A loud, plain reason when it can't be built. */
export function readQuickPlan(raw: unknown): { plan: QuickPlan } | { error: string } {
    const v = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
    if (!v || typeof v !== 'object') return { error: 'The storyboard came through empty — nothing to build.' };
    const plan = v as QuickPlan;
    if (!plan.title?.trim()) return { error: 'The piece needs a title.' };
    if (!Array.isArray(plan.shots) || plan.shots.length === 0) return { error: 'The storyboard has no shots.' };
    if (plan.shots.length > QUICK_MAX_SHOTS) {
        return { error: `That's ${plan.shots.length} shots — this is for quick pieces (up to ${QUICK_MAX_SHOTS}). Something longer wants a screenplay first.` };
    }
    const total = plan.shots.reduce((n, s) => n + secs(s), 0);
    if (total > QUICK_MAX_SECONDS) {
        return { error: `That runs about ${total} seconds — this is for quick pieces (up to ${QUICK_MAX_SECONDS / 60} minutes). Something longer wants a screenplay first.` };
    }
    for (const [i, s] of plan.shots.entries()) {
        if (!String(s?.action ?? '').trim()) return { error: `Shot ${i + 1} has no action.` };
        if (String(s?.prompt ?? '').trim().length < 20) return { error: `Shot ${i + 1} has no picture prompt — every shot needs one.` };
    }
    return { plan };
}

async function hasScreenplay(): Promise<boolean> {
    try {
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        return (useScreenplayStore.getState().document?.lines ?? []).some((l) => String(l.text ?? '').trim());
    } catch {
        return false;
    }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const storyboardQuickPiece: ADTool = {
    key: 'storyboardQuickPiece',
    area: 'storyboard',
    label: 'Storyboard a quick piece',
    description:
        'ONLY for a quick, short piece with NO screenplay (a 30-second spot, a gag, a social clip) when, after ' +
        'asking, it is clear the director wants to go straight to pictures instead of writing a script. ' +
        'Lays out one scene of shots, each with a ready picture prompt. ORDER: film look (setLookPreset) → Bible cards ' +
        '(addBibleCards) → their pictures (makeBiblePicture) → THEN this. If some Bible cards still have no picture, ' +
        'explain the risk and only lay it out with plan.withoutBiblePictures=true when the director insists. ' +
        'Never use it when there is a screenplay ' +
        `(that is the source). Up to ${QUICK_MAX_SHOTS} shots / ${QUICK_MAX_SECONDS / 60} minutes. Adds after existing scenes. ` +
        '`plan` = { title, idea?, look?(the shared visual style, e.g. "35mm film, warm tungsten, shallow depth"), ' +
        'characters?:[{name, description(how they LOOK: age, face, hair, wardrobe)}], locations?:[{name, description}], ' +
        'shots:[{ action(one shootable sentence), prompt(the full picture prompt for this frame — subject, ' +
        'what they do, setting, framing, light, lens/film look; REPEAT each character\'s look and the place in ' +
        `EVERY prompt so the shots match), framing?(${ALL_FRAMINGS.join('|')} or a size name like "full shot"), movement?(static|push-in|pull-out|pan|` +
        'tracking|handheld|dolly|crane…), seconds?(1-15), voiceover?, dialogue?, characters?:[names], location?:name, ' +
        'props?:[names] }], props?:[{name, description}], withoutBiblePictures? }. Use the SAME names as the Bible cards.',
    classification: 'costly',
    params: [{ id: 'plan', type: 'object', required: true, description: 'The quick storyboard (see description for the shape).' }],
    ask: (args) => {
        const r = readQuickPlan(args.plan);
        if ('error' in r) return 'Lay out this storyboard?';
        const { plan } = r;
        const total = plan.shots.reduce((n, s) => n + secs(s), 0);
        const p = useProjectStore.getState().project;
        const realScenes = (p?.scenes ?? []).filter((sc) =>
            !/^untitled scene$/i.test((sc.heading ?? '').trim()) || (p?.shotRows ?? []).some((r) => r.sceneId === sc.id));
        const where = !p ? ' It starts a new project.'
            : realScenes.length > 0 ? ` It goes after your ${plural(realScenes.length, 'scene')} — nothing gets replaced.` : '';
        const noPics = storyCards().filter((e) => !(e.media?.imageRef || e.imageUrl)).map((e) => e.name);
        const risk = noPics.length ? ` ${noPics.join(', ')} ${noPics.length === 1 ? 'has' : 'have'} no Bible picture yet, so the shots may not match.` : '';
        return `Lay out "${plan.title.trim()}" on the storyboard — ${plural(plan.shots.length, 'shot')}, about ${total} seconds, each with its picture prompt ready?${where}${risk}`;
    },
    run: async (args) => {
        const r = readQuickPlan(args.plan);
        if ('error' in r) return { ok: false, message: r.error };
        const { plan } = r;
        if (await hasScreenplay()) {
            return { ok: false, message: "This project has a screenplay — that's the source, so the storyboard comes from the Writer's Room, not from me." };
        }

        // The constraint: Bible pictures first. The director may overrule — recorded below.
        const noPics = storyCards().filter((e) => !(e.media?.imageRef || e.imageUrl)).map((e) => e.name);
        if (storyCards().length === 0 && !plan.withoutBiblePictures) {
            return { ok: false, message: 'The Story Bible is empty — add the characters, location and props first (addBibleCards) so every shot can match them.' };
        }
        if (noPics.length && !plan.withoutBiblePictures) {
            return { ok: false, message: `${noPics.join(', ')} ${noPics.length === 1 ? 'has' : 'have'} no Bible picture yet — make ${noPics.length === 1 ? 'it' : 'them'} first so the shots match, or the director can choose to go ahead anyway.`, data: { needBiblePictures: noPics } };
        }

        const s = useProjectStore.getState();
        if (!s.project) { s.newProject(plan.title.trim()); }
        else if (/^(untitled( project)?|new project|my film)?$/i.test(s.project.name?.trim() ?? '')) {
            s.updateProjectMeta({ name: plan.title.trim() });
        }

        // The Bible + storyboard pages open on the project's story — make sure there is one.
        ensureStoryConcept();

        // Bible first — shots bind to these ids (by id, never by position).
        const byName = new Map<string, BibleEntity>();
        const before = useProjectStore.getState().project?.bibleEntities?.length ?? 0;
        const upsert = (type: 'character' | 'location' | 'object', e: QuickEntity) => {
            const name = e?.name?.trim();
            if (!name) return;
            const st = useProjectStore.getState();
            const found = findEntryByName(st.entitiesByType(type), type, name);   // ONE NAME RULE
            // One Story Bible: a new entry is made by the Story Bible's own create action (its words = the entry's look).
            byName.set(name.toLowerCase(), found ?? bibleActions.createEntry(type, name, { look: e.description }));
        };
        for (const c of plan.characters ?? []) upsert('character', c);
        for (const l of plan.locations ?? []) upsert('location', l);
        for (const pr of plan.props ?? []) upsert('object', pr);
        // Shots may name Bible cards the plan didn't list — bind to whatever already exists.
        for (const e of storyCards()) if (!byName.has(e.name.toLowerCase())) byName.set(e.name.toLowerCase(), e);
        dropBlankBibleCard(isStoryCard);
        const newBible = Math.max(0, (useProjectStore.getState().project?.bibleEntities?.length ?? 0) - before);

        const heading = plan.locations?.[0]?.name ? `${plan.title.trim()} — ${plan.locations[0].name}` : plan.title.trim();
        // A brand-new project carries an empty "UNTITLED SCENE" placeholder. With no screenplay
        // and no shots in it, it's just noise next to the storyboard — clear it (by id).
        {
            const st = useProjectStore.getState();
            for (const sc of st.project?.scenes ?? []) {
                const empty = !(st.project?.shotRows ?? []).some((r) => r.sceneId === sc.id);
                if (empty && /^untitled scene$/i.test((sc.heading ?? '').trim())) st.deleteScene(sc.id);
            }
        }
        const scene = useProjectStore.getState().addScene(heading);
        // Storyboard-only: real scene with no screenplay behind it — never "not in the script anymore".
        useProjectStore.getState().updateScene(scene.id, { storyboardOnly: true, ...(plan.idea ? { dramaticPurpose: plan.idea } : {}) });

        let made = 0;
        const problems: string[] = [];
        for (const [i, sh] of plan.shots.entries()) {
            try {
                const row = useProjectStore.getState().addShotRow(scene.id, sh.action.trim(), {
                    prompt: sh.prompt.trim(),
                    shotFraming: toFraming(sh.framing),
                    movement: toMovement(sh.movement),
                    durationSeconds: secs(sh),
                    voiceover: sh.voiceover || undefined,
                    scriptText: sh.dialogue || undefined,
                    source: 'auto',
                    status: 'suggested',
                });
                const characterIds = (sh.characters ?? [])
                    .map((n) => byName.get(String(n).toLowerCase()))
                    .filter((e): e is BibleEntity => !!e && e.type === 'character')
                    .map((e) => e.id);
                const loc = sh.location ? byName.get(sh.location.toLowerCase()) : undefined;
                const propIds = (sh.props ?? [])
                    .map((n) => byName.get(String(n).toLowerCase()))
                    .filter((e): e is BibleEntity => !!e && e.type === 'object')
                    .map((e) => e.id);
                if (characterIds.length || loc || propIds.length) {
                    // Binding by id makes the storyboard send THESE Bible pictures with the shot.
                    useProjectStore.getState().updateShotRow(row.id, {
                        characterIds,
                        ...(loc && loc.type === 'location' ? { locationId: loc.id } : {}),
                        ...(propIds.length ? { propIds } : {}),
                    });
                }
                made++;
            } catch (err) {
                problems.push(`shot ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }

        // What actually landed — so the AD can check its own work.
        const landed = useProjectStore.getState().project?.shotRows.filter((x) => x.sceneId === scene.id) ?? [];
        const withPrompt = landed.filter((x) => (x.prompt ?? '').trim().length >= 20).length;
        if (made === 0) return { ok: false, message: `No shots landed. ${problems.join('; ')}`.trim() };
        const total = landed.reduce((n, x) => n + (x.durationSeconds ?? 0), 0);
        return {
            ok: problems.length === 0 && withPrompt === landed.length,
            message:
                `Laid out "${plan.title.trim()}": ${plural(landed.length, 'shot')}, about ${total} seconds, ` +
                `${withPrompt} of ${landed.length} with a picture prompt` +
                (newBible > 0 ? `, ${plural(newBible, 'Bible entry', 'Bible entries')} added` : '') + '.' +
                (noPics.length ? ` Laid out before ${noPics.join(', ')} had Bible pictures, as the director chose — those shots may not match.` : '') +
                (problems.length ? ` Didn't land: ${problems.join('; ')}.` : ''),
            data: { navigateTo: '/storyboard', sceneId: scene.id, shots: landed.length, withPrompt, seconds: total,
                shotIds: landed.sort((a, b) => a.order - b.order).map((x, i) => ({ id: x.id, n: i + 1, action: x.action })),
                ...(noPics.length ? { withoutBiblePictures: noPics } : {}) },
        };
    },
};

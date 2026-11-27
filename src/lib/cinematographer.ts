/* ═══════════════════════════════════════════════════════════════
   cinematographer.ts — v1.17 the free cinematographer (no AI, no credits).

   the owner (2026-10-11): "it should use the story … and then select size,
   angle, lens for the user in that scene to give it some coverage, so not
   all shots are the same." Approved mockup: .hermes/dogfood/proto-cinematographer.html

   Reads ONE scene's shots (their text, @mentions, beat type, position) plus
   the directing style, and PROPOSES Size · Angle · Lens per shot, with a
   one-line reason and a plan for the scene. It never writes anything — the
   panel shows the proposal; the user ticks and presses Use. Shots the user
   set by hand are flagged `yours` and are not ticked by default.

   Rules of thumb (a working DP's coverage pattern):
     · the scene opens wide (master), wide lens for space
     · small physical moments (hair, eyes, hands, a breath) → very close, long lens
     · reveals / "appear" / "around" → pull back to medium to show the space
     · two people in one action → medium, so both are in frame
     · the TURN (sudden/violent verbs, power shift) → break the angle (style-dependent: dutch / low)
     · toward camera / impact / payoff (last shot) → extreme close, ultra-wide, low
     · then VARIETY: never three identical sizes in a row; style shifts the mix
       (Wong Kar-wai lives close on long lenses; vérité stays medium on 35mm;
        Soviet montage collides angles; New Wave breaks with dutch + handheld energy)
   ═══════════════════════════════════════════════════════════════ */

import type { Framing } from '@/lib/schema';
import type { CameraAngleId, FocalLengthId } from '@/lib/camera-vocabulary';
import { ALL_FRAMINGS, LINE_SIZES } from '@/lib/coverage/lining';

export interface CineShotIn {
    id: string;
    /** what happens in the shot (action / description) */
    text: string;
    shotFraming?: Framing;
    cameraAngle?: CameraAngleId;
    focalLength?: FocalLengthId;
    beatType?: string;
    /** how many characters the shot is about (cast chips / @mentions) */
    characterCount?: number;
    /** the user set this shot's camera by hand */
    userSet?: boolean;
}

export interface CineSetup { shotFraming: Framing; cameraAngle: CameraAngleId; focalLength: FocalLengthId }

export interface CineProposal extends CineSetup {
    id: string;
    reason: string;
    /** same as the current values → nothing to do */
    same: boolean;
    /** pre-ticked in the panel (changed AND not set by hand) */
    ticked: boolean;
    yours: boolean;
}

export interface CinePlan {
    plan: string;
    style: string;
    shots: CineProposal[];
    mixBefore: Record<Framing, number>;
    mixAfter: Record<Framing, number>;
}

/** C15: size words come from THE size table (lib/coverage/lining.ts). */
export const SIZE_WORD = Object.fromEntries(LINE_SIZES.map((s) => [s.framing, s.label])) as Record<Framing, string>;
const ANGLE_WORD: Partial<Record<CameraAngleId, string>> = { 'eye-level': 'eye level', high: 'high', low: 'low', dutch: 'dutch', overhead: 'overhead', worm: "worm's-eye" };
export const setupLabel = (s: Partial<CineSetup>) =>
    [s.shotFraming ? SIZE_WORD[s.shotFraming] : '—', s.cameraAngle ? (ANGLE_WORD[s.cameraAngle] ?? s.cameraAngle) : '—', s.focalLength && s.focalLength !== 'none' ? s.focalLength : '—'].join(' · ');

interface StyleBias {
    name: string;
    /** angle used to break the rhythm at the turn */
    turnAngle: CameraAngleId;
    /** preferred lens for close work / for wide work */
    closeLens: FocalLengthId; wideLens: FocalLengthId;
    /** pull everything one step closer (+1) or wider (-1) */
    lean: -1 | 0 | 1;
    /** angle rotation for ordinary shots (variety) */
    angles: CameraAngleId[];
}
const STYLES: Record<string, StyleBias> = {
    'classical':       { name: 'Classical',       turnAngle: 'low',   closeLens: '85mm',  wideLens: '24mm', lean: 0,  angles: ['eye-level'] },
    'french-new-wave': { name: 'French New Wave', turnAngle: 'dutch', closeLens: '85mm',  wideLens: '24mm', lean: 0,  angles: ['eye-level', 'eye-level', 'dutch'] },
    'verite':          { name: 'Vérité',          turnAngle: 'eye-level', closeLens: '50mm', wideLens: '35mm', lean: -1, angles: ['eye-level'] },
    'soviet-montage':  { name: 'Soviet Montage',  turnAngle: 'worm',  closeLens: '85mm',  wideLens: '24mm', lean: 0,  angles: ['low', 'high', 'dutch', 'eye-level'] },
    'wong-kar-wai':    { name: 'Wong Kar-wai',    turnAngle: 'low',   closeLens: '135mm', wideLens: '35mm', lean: 1,  angles: ['eye-level', 'low'] },
    'dogma95':         { name: 'Dogma 95',        turnAngle: 'eye-level', closeLens: '50mm', wideLens: '35mm', lean: -1, angles: ['eye-level'] },
};
const ALIASES: Record<string, string> = { bayesian: 'classical', 'new-wave': 'french-new-wave', 'french new wave': 'french-new-wave', 'cinema verite': 'verite', 'vérité': 'verite', 'wong kar-wai': 'wong-kar-wai', 'dogma 95': 'dogma95', 'soviet montage': 'soviet-montage' };
export function resolveCineStyle(id?: string): string {
    const k = (id ?? '').trim().toLowerCase();
    const a = ALIASES[k] ?? k;
    return STYLES[a] ? a : 'classical';
}

const ORDER: Framing[] = ['WS', 'MS', 'MCU', 'CU', 'ECU'];
const step = (f: Framing, d: number): Framing => ORDER[Math.max(0, Math.min(ORDER.length - 1, ORDER.indexOf(f) + d))];

const RX = {
    tiny: /\b(hair|eyes?|eyelids?|lips?|mouth|fingers?|hands?|breath|breathes|blinks?|tear|pupil|twitch|shifts? slightly|flicker|glances?)\b/i,
    reveal: /\b(appear|appears|reveal|reveals|revealing|around (him|her|them|the)|pulls? back|dolly back|we see the|the room|the whole|landscape|skyline|crowd)\b/i,
    turn: /\b(kicks?|punch(es)?|slams?|grabs?|smash(es)?|explodes?|bursts?|crash(es)?|attacks?|throws?|shatters?|runs? through|strikes?|tears? (it|out)|rips?)\b/i,
    impact: /\b(toward (the )?camera|into (the )?lens|at (the )?camera|punches through|hits the|straight at|fills the frame)\b/i,
    insert: /\b(foot|feet|a (winged|single)|object|letter|screen|button|key|ring|watch|phone|orb|glass|the earth|book)\b/i,
    blur: /\b(blur|too fast|barely see|suggestion of)\b/i,
    still: /\b(still|frozen|motionless|flat|graphic|image:)\b/i,
};

function wantFor(s: CineShotIn, i: number, n: number, st: StyleBias): CineSetup & { reason: string } {
    const t = s.text || '';
    const two = (s.characterCount ?? 0) >= 2;
    const ang = (k: number) => st.angles[k % st.angles.length];
    if (i === 0 || /^establish/i.test(t) || s.beatType === 'hook')
        return { shotFraming: 'WS', cameraAngle: 'eye-level', focalLength: st.wideLens, reason: 'opens the scene — a master to set the space' };
    if (RX.impact.test(t) || (i === n - 1 && RX.turn.test(t)))
        return { shotFraming: 'ECU', cameraAngle: 'low', focalLength: '14mm', reason: 'payoff — it comes at the lens; ultra-wide and low for impact' };
    if (RX.turn.test(t) || s.beatType === 'turn')
        return { shotFraming: two ? 'MS' : step('CU', st.lean), cameraAngle: st.turnAngle, focalLength: st.wideLens, reason: two ? 'the turn — both in frame, the angle breaks the rhythm' : 'the turn — the angle breaks the rhythm' };
    if (RX.reveal.test(t))
        return { shotFraming: 'MS', cameraAngle: 'eye-level', focalLength: '35mm', reason: 'a reveal needs room — pull back to show the space' };
    if (RX.blur.test(t) && RX.insert.test(t))
        return { shotFraming: 'CU', cameraAngle: 'low', focalLength: st.closeLens, reason: 'an insert on the detail; low makes it feel big' };
    if (RX.blur.test(t))
        return { shotFraming: 'MCU', cameraAngle: ang(i), focalLength: '50mm', reason: 'something crosses the frame — hold the frame and let it pass' };
    if (RX.tiny.test(t))
        return { shotFraming: step('ECU', Math.min(0, st.lean)), cameraAngle: 'eye-level', focalLength: st.lean < 0 ? '85mm' : '135mm', reason: 'a tiny movement is the whole story here — get very close' };
    if (RX.insert.test(t))
        return { shotFraming: 'CU', cameraAngle: ang(i), focalLength: st.closeLens, reason: 'an insert on the object' };
    if (RX.still.test(t))
        return { shotFraming: 'WS', cameraAngle: 'eye-level', focalLength: '35mm', reason: 'a still, graphic frame — keep it wide and flat' };
    if (two)
        return { shotFraming: step('MS', st.lean), cameraAngle: ang(i), focalLength: '35mm', reason: 'two people in the moment — keep both in frame' };
    return { shotFraming: step('MCU', st.lean), cameraAngle: ang(i), focalLength: '50mm', reason: 'stay with the character' };
}

const emptyMix = (): Record<Framing, number> => Object.fromEntries(ALL_FRAMINGS.map((f) => [f, 0])) as Record<Framing, number>;

/** Propose coverage for one scene. Pure — the caller decides what to apply. */
export function proposeCoverage(shots: CineShotIn[], styleId?: string): CinePlan {
    const sid = resolveCineStyle(styleId);
    const st = STYLES[sid];
    const n = shots.length;
    const raw = shots.map((s, i) => wantFor(s, i, n, st));

    // Variety: never three of the same size in a row — nudge the middle one a step.
    for (let i = 2; i < raw.length; i++) {
        if (raw[i].shotFraming === raw[i - 1].shotFraming && raw[i - 1].shotFraming === raw[i - 2].shotFraming) {
            const f = raw[i - 1].shotFraming;
            raw[i - 1] = { ...raw[i - 1], shotFraming: f === 'ECU' || f === 'CU' ? step(f, -1) : step(f, 1), reason: `${raw[i - 1].reason} (one step ${f === 'ECU' || f === 'CU' ? 'wider' : 'closer'} so three shots in a row don't match)` };
        }
    }
    // Two neighbouring tiny moments: vary the lens so the cut reads (hair → eyes).
    for (let i = 1; i < raw.length; i++) {
        if (raw[i].shotFraming === 'ECU' && raw[i - 1].shotFraming === 'ECU' && raw[i].focalLength === raw[i - 1].focalLength) {
            raw[i] = { ...raw[i], focalLength: raw[i].focalLength === '135mm' ? '85mm' : '135mm', reason: `${raw[i].reason}; pairs with the shot before` };
        }
    }

    const out: CineProposal[] = shots.map((s, i) => {
        const p = raw[i];
        const same = s.shotFraming === p.shotFraming && (s.cameraAngle ?? 'eye-level') === p.cameraAngle && s.focalLength === p.focalLength;
        const yours = !!s.userSet;
        return { id: s.id, shotFraming: p.shotFraming, cameraAngle: p.cameraAngle, focalLength: p.focalLength,
            reason: same ? 'already right — no change' : (yours ? `${p.reason} · you set this shot by hand — tick to accept` : p.reason),
            same, yours, ticked: !same && !yours };
    });

    const mixBefore = emptyMix(); const mixAfter = emptyMix();
    shots.forEach((s) => { if (s.shotFraming) mixBefore[s.shotFraming]++; });
    out.forEach((p) => { mixAfter[p.shotFraming]++; });

    // The plan in one sentence: what the scene does with the camera.
    const parts: string[] = [];
    if (out[0]) parts.push(`open ${SIZE_WORD[out[0].shotFraming].toLowerCase()} on ${out[0].focalLength}`);
    const close = out.filter((p) => p.shotFraming === 'ECU' || p.shotFraming === 'CU').length;
    if (close >= Math.ceil(n / 3)) parts.push(`live close on ${st.closeLens} for the small moments`);
    const turnI = out.findIndex((p, i) => i > 0 && p.cameraAngle === st.turnAngle && st.turnAngle !== 'eye-level' && /turn/.test(raw[i].reason));
    if (turnI > 0) parts.push(`break the rhythm with a ${ANGLE_WORD[st.turnAngle]} angle at the turn`);
    const last = out[n - 1];
    if (n > 1 && last) parts.push(`end ${SIZE_WORD[last.shotFraming].toLowerCase()}${last.cameraAngle !== 'eye-level' ? `, ${ANGLE_WORD[last.cameraAngle]}` : ''} on ${last.focalLength}`);
    return { plan: parts.length ? parts.join(', then ') + '.' : 'No shots in this scene yet.', style: st.name, shots: out, mixBefore, mixAfter };
}

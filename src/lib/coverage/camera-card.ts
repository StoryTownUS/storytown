/* ═══════════════════════════════════════════════════════════════
   Coverage C15 §6 — the camera card's rows (pure).
   One row per setting the shot ALREADY saves (ShotRow: shotFraming, shotComposition, cameraAngle,
   movement, focalLength, aperture) — no new fields except the sizes. Every value is a plain word.
     Simple   = Lens (film names, first) + Size (the 4 groups) + Move; the card adds a read-only "Sees:" line after Size (t_4dcfdfab)
     Advanced = Lens + Size (all 12) + In frame + Angle + Move + Aperture   (t_d80c22d5)
   The card (components/coverage/CameraCard.tsx) and the AD tool (setShotCamera) both read these
   rows and both save through ONE function (components/coverage/camera-actions.ts setShotCamera).
   PURE: no React, no store, no randomness.
   ═══════════════════════════════════════════════════════════════ */
import type { Composition, Framing, Movement, ShotRow } from '@/lib/schema';
import { CAMERA_ANGLE_OPTIONS, MOVEMENT_OPTIONS, FOCAL_LENGTH_MAP, APERTURE_OPTIONS } from '@/lib/camera-vocabulary';
import type { CameraAngleId, FocalLengthId, ApertureId } from '@/lib/camera-vocabulary';
import { sizeMenu, sizeInfo, framingLabel, parseLineSize, framingOfSize } from './lining';
import { MOVE_TERMS, moveTermInfo, parseMoveTerm, shotMoveTerm, type MoveTerm } from './move-terms';
import { LENS_CHOICES, lensName } from './lens';

export type CameraRowId = 'size' | 'inFrame' | 'angle' | 'move' | 'lens' | 'aperture';
export interface CameraChoice { value: string; label: string }
export interface CameraRow {
    id: CameraRowId;
    label: string;
    /** Shown after the values (Lens: "mm"). */
    unit?: string;
    /** True = shown only in Advanced. */
    advanced: boolean;
    choices: CameraChoice[];
}

/** The camera-card shot fields (all already on ShotRow). */
export type CameraFields = Pick<ShotRow, 'shotFraming' | 'shotComposition' | 'cameraAngle' | 'movement' | 'focalLength' | 'aperture'> & {
    /** C16c (Coverage): the crew's exact move word ("dolly-left"), saved on the shot's camera move. */
    moveTerm?: MoveTerm | null;
};

const IN_FRAME: { value: Composition; label: string }[] = [
    { value: 'single', label: 'Single' },
    { value: 'two-shot', label: 'Two-shot' },
    { value: 'over-shoulder', label: 'Over the shoulder' },
    { value: 'group', label: 'Group' },
];
/** Film words, first letter up only ("Eye-Level" → "Eye level", "Push-In" → "Push-in"). */
const plain = (label: string) => label.charAt(0) + label.slice(1).toLowerCase();
const ANGLE_WORD: Partial<Record<CameraAngleId, string>> = { 'eye-level': 'Eye level' };

const ROW_ANGLE: CameraChoice[] = CAMERA_ANGLE_OPTIONS.filter((o) => o.value !== 'none')
    .map((o) => ({ value: o.value, label: ANGLE_WORD[o.value as CameraAngleId] ?? plain(o.label) }));
/** C16c: the crew's words (move-terms.ts MOVE_TERMS). A saved word with no single term (Dolly, Crane, Whip-pan)
 *  shows as itself (moveChoiceOf). */
const ROW_MOVE: CameraChoice[] = MOVE_TERMS.map((t) => ({ value: t.id, label: t.label }));
const movementWord = (m: string) => plain(MOVEMENT_OPTIONS.find((o) => o.value === m)?.label ?? m);
/** t_d80c22d5: the film names, mm order ("35mm wide-normal") — lens.ts LENS_CHOICES. */
const ROW_LENS: CameraChoice[] = LENS_CHOICES.map((c) => ({ ...c }));
const ROW_APERTURE: CameraChoice[] = APERTURE_OPTIONS.filter((o) => o.value !== 'none').map((o) => ({ value: o.value, label: o.label }));

/** The card's rows, top to bottom. t_d80c22d5 (owner 2026-10-29): Simple = Lens · Size · Move (the card puts
 *  a read-only "Sees:" line after Size — the dots in the cone, t_4dcfdfab); Single / Two-shot / Group comes from how many it sees, so
 *  In frame is Advanced only. Advanced adds In frame, Angle, Aperture. */
export function cameraRows(mode: 'simple' | 'advanced'): CameraRow[] {
    const rows: CameraRow[] = [
        { id: 'lens', label: 'Lens', advanced: false, choices: ROW_LENS },
        { id: 'size', label: 'Size', advanced: false, choices: sizeMenu(mode).map((s) => ({ value: s.framing, label: s.label })) },
        { id: 'move', label: 'Move', advanced: false, choices: ROW_MOVE },
    ];
    if (mode === 'advanced') {
        rows.splice(2, 0,
            { id: 'inFrame', label: 'In frame', advanced: true, choices: IN_FRAME },
            { id: 'angle', label: 'Angle', advanced: true, choices: ROW_ANGLE });
        rows.push({ id: 'aperture', label: 'Aperture', advanced: true, choices: ROW_APERTURE });
    }
    return rows;
}

/** The chosen value of a row for this shot (the accent one); null = nothing saved for it.
 *  C16c ONE source: the Size row shows the shot's EXACT size in Simple too (a Medium Close-Up reads Medium
 *  Close-Up everywhere — the card adds it to the Simple list, `rowChoices`). Move = the crew's term. */
export function chosenValue(shot: CameraFields, row: CameraRowId, _mode: 'simple' | 'advanced'): string | null {
    switch (row) {
        case 'size': return sizeInfo(shot.shotFraming ?? 'MS').framing;
        case 'inFrame': return shot.shotComposition ?? 'single';
        case 'angle': return shot.cameraAngle && shot.cameraAngle !== 'none' ? shot.cameraAngle : 'eye-level';
        case 'move': return shotMoveTerm(shot.movement, shot.moveTerm) ?? shot.movement ?? 'static';
        case 'lens': return shot.focalLength && shot.focalLength !== 'none' ? shot.focalLength : null;
        case 'aperture': return shot.aperture && shot.aperture !== 'none' ? shot.aperture : null;
    }
}

/** A row's pull-down choices for this shot: the row's own, plus the shot's saved value when the list lacks it
 *  (Simple's Size for a Medium Close-Up; a Dolly with no direction) — the pull-down never lies. */
export function rowChoices(row: CameraRow, shot: CameraFields): CameraChoice[] {
    const on = chosenValue(shot, row.id, 'advanced');
    if (on === null || row.choices.some((c) => c.value === on)) return row.choices;
    const label = row.id === 'size' ? framingLabel(on as Framing) : row.id === 'move' ? movementWord(on)
        : row.id === 'lens' ? lensName(on as FocalLengthId) : on;
    return [...row.choices, { value: on, label }];
}

const ALL_ROWS = cameraRows('advanced');

/** A value the way people say it ("Full", "full shot", "push in", "50", "50mm", "f/2", "2") → the saved value.
 *  null = not one of the row's values. Move: the crew's words ("dolly left", "orbit") → the saved movement word. */
export function parseCameraValue(row: CameraRowId, word: string): string | null {
    const w = String(word ?? '').trim().toLowerCase();
    if (!w) return null;
    if (row === 'size') {
        const named = sizeMenu('advanced').find((s) => s.framing.toLowerCase() === w);
        if (named) return named.framing;
        return parseSize(w);
    }
    if (row === 'move') {
        const t = parseMoveTerm(w);
        if (t) return moveTermInfo(t).movement;
        const n = w.replace(/[\s_]+/g, '-');
        return MOVEMENT_OPTIONS.find((o) => o.value === n || o.label.toLowerCase() === w)?.value ?? null;
    }
    if (row === 'lens') {
        // t_d80c22d5: any saved lens by its mm ("35", "35mm", "35mm wide-normal") — '14mm' too (old saves / the AD)
        const mm = /^(\d+)\s*(mm)?\b/.exec(w)?.[1];
        const id = mm ? `${mm}mm` : null;
        return id && id !== 'none' && id in FOCAL_LENGTH_MAP ? id : null;
    }
    const choices = ALL_ROWS.find((r) => r.id === row)!.choices;
    const norm0 = (s: string) => s.toLowerCase().replace(/[\s_'’-]+/g, '').replace(/mm$/, '').replace(/^f\//, '').replace(/shot$/, '');
    // H-RUN-23: "low angle" / "high angle" / "Dutch angle" = Low / High / Dutch (the film words say "angle")
    const norm = (s: string) => (row === 'angle' ? norm0(s).replace(/angle$/, '') : norm0(s));
    const n = norm(w);
    // H-RUN-27: plain film names for the angles the card already has.
    const said = row === 'angle' ? ({ birdseye: 'overhead', birdseyeview: 'overhead', topdown: 'overhead', topshot: 'overhead', canted: 'dutch', dutchtilt: 'dutch', tilted: 'dutch', eye: 'eye-level', neutral: 'eye-level', straighton: 'eye-level', wormseyeview: 'worm', lowangleshot: 'low', highangleshot: 'high' } as Record<string, string>)[n] : undefined;
    if (said && choices.some((c) => c.value === said)) return said;
    return choices.find((c) => norm(c.value) === n || norm(c.label) === n)?.value ?? null;
}

function parseSize(w: string): Framing | null {
    const s = parseLineSize(w);
    return s ? framingOfSize(s) : null;
}

/** What one pick saves on the shot (only the camera-card fields). */
export function cameraPatch(row: CameraRowId, value: string): Partial<CameraFields> {
    const v = parseCameraValue(row, value);
    if (v === null) throw new Error(`"${value}" is not a ${ALL_ROWS.find((r) => r.id === row)!.label.toLowerCase()} the camera card knows.`);
    switch (row) {
        case 'size': return { shotFraming: v as Framing };
        case 'inFrame': return { shotComposition: v as Composition };
        case 'angle': return { cameraAngle: v as CameraAngleId };
        case 'move': return { movement: v as Movement };
        case 'lens': return { focalLength: v as FocalLengthId };
        case 'aperture': return { aperture: v as ApertureId };
    }
}

/** t_4dcfdfab: the camera card's one read-only line — who the camera's cone sees (names, centre of frame first).
 *  "Sees: Cymbal Players" / "Sees: nobody — turn the camera or move someone in". */
export const SEES_NOBODY = 'Sees: nobody — turn the camera or move someone in';
export function seesLine(names: readonly string[]): string {
    return names.length ? `Sees: ${names.join(', ')}` : SEES_NOBODY;
}

/** The card's "Reads as:" line, plain words: "Medium single, eye level, push-in, 50mm at f/2". */
export function readsAs(shot: CameraFields): string {
    const label = (row: CameraRowId) => {
        const v = chosenValue(shot, row, 'advanced');
        if (v === null) return null;
        return ALL_ROWS.find((r) => r.id === row)!.choices.find((c) => c.value === v)?.label ?? (row === 'move' ? movementWord(v) : null);
    };
    const size = framingLabel(sizeInfo(shot.shotFraming ?? 'MS').framing);
    const head = `${size} ${(label('inFrame') ?? 'Single').toLowerCase()}`;
    const parts = [head, (label('angle') ?? 'Eye level').toLowerCase(), (label('move') ?? 'Static').toLowerCase()];
    const lens = chosenValue(shot, 'lens', 'advanced'); // the saved id is already "50mm"
    const ap = label('aperture');
    if (lens && ap) parts.push(`${lens} at ${ap}`);
    else if (lens) parts.push(lens);
    else if (ap) parts.push(ap);
    return parts.join(', ');
}

/** The shot row's ONE camera line, always in this order: Size · Angle · Movement · Lens. The size is the SAVED size's own word
 *  (the word every other place shows); a size or lens nobody picked is not made up. */
export function cameraLine(shot: CameraFields): string {
    const label = (row: CameraRowId) => {
        const v = chosenValue(shot, row, 'advanced');
        return rowChoices(ALL_ROWS.find((r) => r.id === row)!, shot).find((c) => c.value === v)?.label ?? null;
    };
    const size = framingLabel(shot.shotFraming);
    return [size.charAt(0).toUpperCase() + size.slice(1), label('angle'), label('move'), chosenValue(shot, 'lens', 'advanced')].filter(Boolean).join(' · ');
}

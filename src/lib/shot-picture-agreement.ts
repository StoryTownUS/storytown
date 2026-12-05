/* ═══════════════════════════════════════════════════════════════
   PICTURE, PREVIS AND LENGTHS (agreement checks A4–A6, owner 2026-12-02, shot plan Step 9). PURE, writes nothing, no pixels.
     madeFromOf(read)          what a picture made NOW is made from: its people left to right, its camera, where the room's things are.
                               Saved on the take by its ONE writer (landShotPicture) — never made again later.
     pictureAgreement(...)     the picked picture's key against today's shot.
     previsFinding / lengthsFinding / notPlacedWords / lookWords   the other words.
   A take with no key (made before this) is never a warning. Identity by id.
   ═══════════════════════════════════════════════════════════════ */
import type { BibleEntity, PictureMadeFrom, Project, ShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { readShot, type ShotRead } from '@/lib/shot-read';
import { roomThirdWords } from '@/lib/coverage/placement-words';
import { isBackgroundGroup } from '@/lib/background-cast';
import { previsLengthOfRow } from '@/lib/shot-lengths';
import { pickedPrevisTake } from '@/lib/set3d/previs-print';

type People = readonly Pick<BibleEntity, 'id' | 'name'>[];
type Read = Pick<ShotRead, 'start' | 'picture'>;

const names = (ids: readonly string[], people: People) => ids.map((id) => people.find((e) => e.id === id)?.name ?? 'someone').join(', ') || 'nobody';
const tenth = (n: number) => Math.round(n * 10) / 10;

/** Who the picture shows, left to right (someone with no place in the frame comes last). */
export const pictureOrder = (r: Read): string[] => [...new Set([...(r.start?.across ?? []).filter((id) => r.picture.includes(id)), ...r.picture])];

export function madeFromOf(r: Read): PictureMadeFrom {
    const c = r.start?.camera;
    return {
        people: pictureOrder(r),
        camera: c ? { x: tenth(c.x), y: tenth(c.y), turn: (Math.round((Math.atan2(c.aim.y - c.y, c.aim.x - c.x) * 180) / Math.PI) + 360) % 360, lensMm: Math.round(c.lensMm) } : null,
        room: (r.start?.room ?? []).map(roomThirdWords),
    };
}

const pickedMeta = (row: Pick<ShotRow, 'media'>) => row.media?.imageVersionMeta?.find((m) => m.ref === row.media?.imageRef);

export type PictureAgreement =
    | { state: 'same' }
    /** Made before the app kept this check: a quiet note, never a warning. */
    | { state: 'old'; words: string }
    | { state: 'changed'; words: string; key: string };

/** The compare, for a shot already read. null = the shot has no picture. */
export function pictureState(row: Pick<ShotRow, 'media'>, read: Read | null, people: People): PictureAgreement | null {
    if (!read || !row.media?.imageRef) return null;
    const was = pickedMeta(row)?.madeFrom, now = madeFromOf(read);
    if (!was) return { state: 'old', words: 'This picture was made before the app kept this check.' };
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const a = was.camera, b = now.camera;
    const moved = a && b ? [
        ...(a.x !== b.x || a.y !== b.y ? ['moved'] : []),
        ...(a.turn !== b.turn ? ['turned'] : []),
    ].join(' and ') : '';
    const why = [
        ...(!a && b ? ['the shot had a camera'] : a && !b ? ['the camera was taken off'] : []),
        ...(moved ? [`the camera ${moved}`] : []),
        ...(a && b && a.lensMm !== b.lensMm ? ['the lens changed'] : []),
    ];
    if (!why.length && !same(was.people, now.people)) why.push('the people in it changed');
    if (!why.length && !same(was.room, now.room)) why.push('the room changed');
    if (!why.length) return { state: 'same' };
    const who = same(was.people, now.people) ? `it shows ${names(was.people, people)}, and so does the shot now`
        : same([...was.people].sort(), [...now.people].sort()) ? `left to right it shows ${names(was.people, people)}; the shot now opens on ${names(now.people, people)}`
            : `it shows ${names(was.people, people)}; the shot now opens on ${names(now.people, people)}`;
    return { state: 'changed', words: `This picture was made before ${why.join(' and ')}: ${who}.`, key: JSON.stringify([row.media.imageRef, now]) };
}

/** THE read: does the picked picture still show this shot? null = no such shot, or no picture. */
export function pictureAgreement(row: ShotRow, project: Pick<Project, 'scenes' | 'bibleEntities' | 'shotRows'> & Partial<Pick<Project, 'coverage'>>, lines: readonly ScreenplayLine[]): PictureAgreement | null {
    return pictureState(row, readShot(project, row.id, lines), project.bibleEntities);
}

/** The picked previs take, and whether the Blocking changed since it was printed (previsStatusOf, read only). */
export interface PrevisNow { n: number; changed: boolean }

/** A5: the picture against the picked previs take. Both old = nothing said here (each has its own line). */
export function previsFinding(picture: PictureAgreement | null, previs: PrevisNow | null | undefined): { words: string; key: string } | null {
    if (!previs || !picture || picture.state === 'old' || previs.changed === (picture.state === 'changed')) return null;
    return {
        key: `${previs.n}|${picture.state === 'changed' ? picture.key : 'previs'}`,
        words: previs.changed
            ? `Previs take ${previs.n} was printed before the Blocking changed; the picture shows the shot as it is now.`
            : `Previs take ${previs.n} shows the shot as it is now; the picture does not.`,
    };
}

/** How far apart two lengths may be before it is said (seconds). */
export const LENGTH_TOLERANCE_S = 0.5;
const s = (n: number) => `${+n.toFixed(1)} s`;

/** A6: previs ↔ shot ↔ clip. `clips` = the lengths of this shot's Muybridge shots. */
export function lengthsFinding(row: ShotRow, clips: readonly number[]): { words: string; key: string } | null {
    const take = pickedPrevisTake(row)?.lengthS, shot = previsLengthOfRow(row);
    const all = [
        ...(take ? [{ name: 'previs', s: take }] : []),
        ...(shot.set ? [{ name: 'shot', s: shot.seconds }] : []),
        ...[...new Set(clips.map((n) => +n.toFixed(1)))].sort((a, b) => a - b).map((n) => ({ name: 'clip', s: n })),
    ];
    if (all.length < 2) return null;
    const secs = all.map((x) => x.s);
    if (Math.max(...secs) - Math.min(...secs) <= LENGTH_TOLERANCE_S + 1e-6) return null;
    const said = all.map((x) => `${x.name} ${s(x.s)}`).join(', ');
    return { words: `The lengths are more than half a second apart: ${said}.`, key: said };
}

/** In the picture, with no place in Blocking (what used to refuse the picture). Who A1 already calls missing is not said twice. */
export function notPlacedWords(read: ShotRead | null, people: readonly BibleEntity[]): string | null {
    if (!read?.start) return null;
    const ids = read.picture.filter((id) => {
        const e = people.find((x) => x.id === id);
        return e && !isBackgroundGroup(e) && !read.start!.inRoom.includes(id) && !read.agreement?.missing.includes(id);
    });
    if (!ids.length) return null;
    const one = ids.length === 1;
    return `${names(ids, people)} ${one ? 'is' : 'are'} in this shot's cast but ${one ? 'has' : 'have'} no place in Blocking, so the picture may put them anywhere.`;
}

/** What the vision look answered: people left to right (names), and the side of each door / window it saw. */
export interface LookSeen { people: string[]; sides: { name: string; side: 'left' | 'middle' | 'right' }[] }

/** The look against what the shot expects. Reversed people, or every door / window on the other side = "looks mirrored". */
export function lookWords(seen: LookSeen, expected: { people: string[]; sides: LookSeen['sides'] }): { ok: boolean; words: string } {
    const low = (x: string) => x.trim().toLowerCase().replace(/^the /, '');
    const got = seen.people.map(low), want = expected.people.map(low);
    const list = (n: readonly string[]) => n.join(', ') || 'nobody';
    const other = { left: 'right', right: 'left', middle: 'middle' } as const;
    // only a thing on ONE side in the shot can tell left from right
    const sides = expected.sides.filter((e) => e.side !== 'middle' && expected.sides.filter((x) => low(x.name) === low(e.name)).length === 1)
        .flatMap((e) => seen.sides.filter((x) => low(x.name) === low(e.name)).map((x) => ({ ...e, seen: x.side })));
    const both = want.filter((n) => got.includes(n)), gotBoth = got.filter((n) => want.includes(n));
    const reversed = both.length > 1 && both.join('|') !== gotBoth.join('|') && both.join('|') === [...gotBoth].reverse().join('|');
    const flipped = sides.length > 0 && sides.every((x) => x.seen === other[x.side]);
    const out: string[] = [];
    if (reversed || (flipped && both.join('|') === gotBoth.join('|') && both.length < 2)) out.push('The picture looks mirrored.');
    const missing = expected.people.filter((n) => !got.includes(low(n))), extra = seen.people.filter((n) => !want.includes(low(n)));
    if (missing.length) out.push(`Not seen: ${list(missing)}.`);
    if (extra.length) out.push(`Also seen: ${list(extra)}.`);
    if (both.join('|') !== gotBoth.join('|')) out.push(`Left to right it shows ${list(seen.people)}; the shot has ${list(expected.people)}.`);
    for (const x of sides) if (x.seen !== x.side) out.push(`The ${x.name} is on the ${x.seen}; in the shot it is on the ${x.side}.`);
    return { ok: !out.length, words: out.join(' ') || `The picture matches the shot: left to right ${list(expected.people)}.` };
}

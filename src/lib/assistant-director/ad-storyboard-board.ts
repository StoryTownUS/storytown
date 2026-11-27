/* ═══════════════════════════════════════════════════════════════
   Assistant Director — READ THE STORYBOARD (storyboard-doors-1, owner GO 2026-11-25)

   The audit's biggest gap: the AD could not see the board (which shots have a picture, how many takes, which is
   current, the frame shape), so it guessed. `readStoryboard` reads the SAME data the cards draw:
   project.shotRows in board order (scenes by `order`, then shots by `order` — the rule the card's label "1A" uses,
   ad-plain-names storyboardShotName), each shot's takes from `allTakeRefsForShot` (the very list
   useShotPictureStates hydrates the card's version row from), the current take = `media.imageRef`, hidden takes =
   `hiddenShotTakes`, the frame shape in the format menu's words (aspect-options ASPECTS), the picture model =
   the storyboard Model menu's pick (resolveImageEngine). Nothing is copied; nothing is changed.
   `storyboardCounts` = the SAME rows, counted — the state report's Storyboard line.
   The tool itself is ad-storyboard-read.ts (light: this module loads only when it runs — it pulls shot-picture-edit).
   ═══════════════════════════════════════════════════════════════ */

import type { BinAsset, Scene, ShotRow } from '@/lib/schema';
import { allTakeRefsForShot } from '@/hooks/use-shot-picture-states';
import { hiddenShotTakes } from '@/lib/shot-picture-edit';
import { ASPECTS } from '@/lib/aspect-options';
import { storyboardCodeOf, sceneNotesWords } from './ad-plain-names';
import { SCENE_COLORS } from '@/lib/storyboard-doors';
import { isShotKept } from '@/lib/shot-kept';

/** Board projects bigger than this are read per scene (counts + labels), with `scene` to read one in full. */
export const STORYBOARD_READ_MAX_SHOTS = 40;

type BoardProject = { scenes: readonly Scene[]; shotRows: readonly ShotRow[]; binAssets?: readonly BinAsset[]; safeLines?: { on: boolean; also?: string[] } };

/** shape-not-resolution: the Film menu's Safe lines, in the header's words ("safe lines: on, also for 9:16"). */
export function safeLinesWords(s: { on: boolean; also?: string[] } | undefined): string {
    if (!s?.on) return 'safe lines: off';
    return s.also?.length ? `safe lines: on, also for ${s.also.join(', ')}` : 'safe lines: on';
}

export interface BoardTake { name: string; ref: string; model?: string; hidden?: true }
export interface BoardShot {
    id: string; label: string; sceneId: string; sceneNo: number; words: string;
    picture: boolean; takes: BoardTake[]; current: string | null;
    /** Keep selected ran (= the approval; an old project's approved shot counts) — lib/shot-kept. */
    kept: boolean; cameraLocked: boolean; shape?: string;
}

/** The format menu's own word for a shape ("Auto" for none). */
export const shapeWord = (v: string | null | undefined) => ASPECTS.find((a) => a.v === (v || 'auto'))?.label ?? String(v);

const letter = (n: number): string => (n < 26 ? String.fromCharCode(65 + n) : letter(Math.floor(n / 26) - 1) + String.fromCharCode(65 + (n % 26)));

/** Every Storyboard shot in board order, as the cards show it. Pure (tested). */
export function storyboardShots(p: BoardProject | null | undefined): BoardShot[] {
    if (!p) return [];
    const scenes = [...p.scenes].sort((a, b) => a.order - b.order);
    const sceneNo = new Map(scenes.map((s, i) => [s.id, i + 1]));
    const rows = [...p.shotRows].sort((a, b) => ((sceneNo.get(a.sceneId) ?? 1e9) - (sceneNo.get(b.sceneId) ?? 1e9)) || a.order - b.order);
    return rows.map((row) => {
        const meta = row.media?.imageVersionMeta ?? [];
        const hidden = new Set(hiddenShotTakes(row.media));
        const takes = allTakeRefsForShot(row, p.binAssets).map((ref, i): BoardTake => {
            const m = meta.find((x) => x.ref === ref);
            const model = m?.modelAnswered || m?.modelAsked || (m?.provider && m.provider !== 'edited' ? m.provider : undefined);
            return { name: m?.label || `Take ${letter(i)}`, ref, ...(model ? { model } : {}), ...(hidden.has(ref) ? { hidden: true as const } : {}) };
        });
        const current = row.media?.imageRef ?? (takes.length ? takes[takes.length - 1].ref : null);
        return {
            id: row.id, label: storyboardCodeOf(row.id, p) ?? row.id, sceneId: row.sceneId, sceneNo: sceneNo.get(row.sceneId) ?? 0,
            words: String(row.action ?? '').split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 120) ?? '',
            picture: takes.length > 0, takes, current,
            kept: isShotKept(row), cameraLocked: !!row.grammarLock?.locked,
            ...(row.aspectRatioOverride ? { shape: shapeWord(row.aspectRatioOverride) } : {}),
        };
    });
}

/** The state report's numbers — the SAME rows readStoryboard lists. */
export function storyboardCounts(p: BoardProject | null | undefined): { shots: number; withPicture: number; without: number } {
    const s = storyboardShots(p);
    const withPicture = s.filter((x) => x.picture).length;
    return { shots: s.length, withPicture, without: s.length - withPicture };
}

function shotLine(s: BoardShot): string {
    const takes = s.takes.map((t) => `${t.ref === s.current ? '*' : ''}${t.name}${t.model ? ` [${t.model}]` : ''}${t.hidden ? ' (hidden)' : ''}`);
    const marks = [s.kept && 'kept (Keep selected)', s.cameraLocked && 'camera locked', s.shape && `own shape ${s.shape}`].filter(Boolean);
    return `${s.label} [id ${s.id}] · "${s.words || '(no words)'}" · ${s.picture ? `picture: yes · takes: ${takes.join(', ')}` : 'picture: none'}${marks.length ? ` · ${marks.join(' · ')}` : ''}`;
}

/** board-read-notes (2026-11-26): a scene's header notes + colour tag, as the header shows them. Without this line the
 *  AD had no read of the notes and guessed from its last edit (denied a saved picture note). No ids in the words. */
function sceneNotesLine(sc: Scene, n: number): string {
    const color = sc.color ? SCENE_COLORS.find((c) => c.value === sc.color)?.label ?? sc.color : '';
    return `Scene ${n} notes: ${sceneNotesWords(sc.notes)}${color ? ` · tagged ${color}` : ''}`;
}
const sceneNotesData = (sc: Scene, n: number) => ({
    id: sc.id, sceneNo: n, color: sc.color ?? null,
    notes: (sc.notes ?? []).map((x, i) => ({ n: i + 1, text: x.text, picture: !!x.imageRef })),
});

/** The read, as words + data. Pure (tested). `scene` = a scene number ("2") or id → that scene only, in full. */
export function storyboardReadout(p: BoardProject | null | undefined, look: { aspect: string | null; model: string }, scene?: string) {
    const all = storyboardShots(p);
    const want = String(scene ?? '').trim();
    const sorted = p ? [...p.scenes].sort((a, b) => a.order - b.order) : [];
    const sceneIds = sorted.map((s) => s.id);
    const sceneId = !want ? '' : sceneIds.includes(want) ? want : sceneIds[Number(want.replace(/^scene\s*/i, '')) - 1] ?? '';
    if (want && !sceneId) return { ok: false as const, message: `There is no scene "${want}" on the Storyboard (it has ${sceneIds.length}: say a number 1–${sceneIds.length}).` };
    const shots = sceneId ? all.filter((s) => s.sceneId === sceneId) : all;
    const n = storyboardCounts(p);
    const head = [
        `Storyboard: ${n.shots} shot${n.shots === 1 ? '' : 's'} (${n.withPicture} with a picture, ${n.without} without) · frame shape ${shapeWord(look.aspect)} (the format menu) · ${safeLinesWords(p?.safeLines)} · picture model ${look.model}.`,
        '* = the CURRENT take (the one the card shows). Takes keep their names; none is ever thrown away.',
    ];
    if (!sceneId && shots.length > STORYBOARD_READ_MAX_SHOTS) {
        const per = sceneIds.map((id, i) => {
            const s = all.filter((x) => x.sceneId === id);
            const notes = sceneNotesLine(sorted[i], i + 1);
            if (!s.length) return notes;
            const pics = s.filter((x) => x.picture).length;
            return `${notes}\nScene ${i + 1}: ${s.length} shots (${s[0].label}–${s[s.length - 1].label}), ${pics} with a picture, ${s.length - pics} without${s.some((x) => !x.picture) ? ` — need one: ${s.filter((x) => !x.picture).map((x) => x.label).join(', ')}` : ''}`;
        });
        return { ok: true as const, message: [...head, ...per, `Too many shots to list one by one — call readStoryboard with scene (a number) to read one scene in full.`].join('\n'), data: { counts: n, shape: look.aspect ?? 'auto', model: look.model, summarized: true, scenes: sorted.map((sc, i) => sceneNotesData(sc, i + 1)) } };
    }
    // Each listed scene: its notes line, then its shots (board order). A scene with no shots still shows its notes.
    const listed = sorted.map((sc, i) => ({ sc, i })).filter(({ sc }) => !sceneId || sc.id === sceneId);
    const body = listed.flatMap(({ sc, i }) => [sceneNotesLine(sc, i + 1), ...shots.filter((s) => s.sceneId === sc.id).map(shotLine)]);
    const orphans = shots.filter((s) => !sceneIds.includes(s.sceneId)).map(shotLine);
    return { ok: true as const, message: [...head, ...(shots.length ? [] : ['(no shots yet)']), ...body, ...orphans].join('\n'), data: { counts: n, shape: look.aspect ?? 'auto', model: look.model, shots, scenes: listed.map(({ sc, i }) => sceneNotesData(sc, i + 1)) } };
}


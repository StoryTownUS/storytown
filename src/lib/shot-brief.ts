/* ═══════════════════════════════════════════════════════════════
   shot-brief.ts — v1.18 what the AD knows when you "Ask the AD" about a shot.

   the owner (2026-10-12): Enhance made prompts "fancier, cinematic" with a
   random LLM call that knew nothing of the story. Instead the card's button
   opens the AD, focused on THIS shot, with the story around it — so the AD
   can find the holes ("familiar to whom?", "a still can't move") and work
   the picture description out WITH the user, then send it back to the card.

   Pure: builds a plain-text brief from the project + screenplay lines.
   It is sent to the AD as page context (not shown as a chat bubble).
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity, Project, ShotRow, Scene } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { scriptSceneOrder } from '@/lib/script-scene-order';
import { placeShots, shotBibleContext, shotCast } from '@/lib/shot-bible-context';
import { formatShotLabel } from '@/lib/shot-label';
import { shotLetterOf } from '@/lib/shot-letters';
import { SIZE_WORD } from '@/lib/cinematographer';

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export interface ShotBrief { label: string; text: string }

/** Words a still picture can't show — the free, instant check (shown on the card + given to the AD). */
const STILL_CANT = /\b(moving|moves|move|begins? to|starts? to|continues?|already|slowly|suddenly|then|we see|we barely see|we hear|familiar|remembers?|realizes?|feels?|thinks?|knows?|wants?|again|keeps?)\b/gi;
export function stillImageHoles(text: string): string[] {
    const found = new Set<string>();
    for (const m of (text || '').matchAll(STILL_CANT)) found.add(m[0].toLowerCase());
    return [...found];
}

export function buildShotBrief(args: {
    shotId: string;
    shotRows: ShotRow[];
    scenes: Scene[];
    lines: ScreenplayLine[];
    bible: BibleEntity[];
    directingStyle?: string;
    /** t_f7da2c22: the project's Coverage — with it, who is in frame = the camera (shotCast), not the names. */
    coverage?: Project['coverage'];
}): ShotBrief | null {
    const { shotId, shotRows, scenes, lines, bible, coverage } = args;
    const shot = shotRows.find((r) => r.id === shotId);
    if (!shot) return null;
    const order = scriptSceneOrder(scenes, lines);
    const hit = order.ordered.find((o) => o.scene.id === shot.sceneId);
    const scene = hit?.scene ?? scenes.find((s) => s.id === shot.sceneId);
    const sceneShots = shotRows.filter((r) => r.sceneId === shot.sceneId).sort((a, b) => a.order - b.order);
    const idx = sceneShots.findIndex((r) => r.id === shotId);
    const num = hit?.number;
    const labelOf = (i: number) => (num ? formatShotLabel(num, shotLetterOf(sceneShots[i]?.id ?? '', sceneShots) || i) : `shot ${i + 1}`);
    const label = labelOf(idx);

    // the scene's script text (heading → next heading), trimmed
    let sceneText = '';
    if (scene) {
        const start = lines.findIndex((l) => l.type === 'scene-heading' && l.text.trim().toUpperCase() === scene.heading.trim().toUpperCase());
        if (start >= 0) {
            const out: string[] = [];
            for (let i = start; i < lines.length; i++) {
                if (i > start && lines[i].type === 'scene-heading') break;
                const l = lines[i];
                if (!l.text.trim()) continue;
                out.push(l.type === 'character' ? `\n${l.text.trim()}` : l.type === 'dialogue' ? `  "${l.text.trim()}"` : l.text.trim());
            }
            sceneText = clip(out.join('\n'), 2400);
        }
    }

    const cast = shotCast(shot, lines, bible, coverage ? { coverage, scenes, shotRows } : undefined);
    const place = placeShots(shotRows, lines, scenes).get(shot.id) ?? {};
    const ctx = shotBibleContext(shot, place, bible, cast.all);
    const loc = bible.find((e) => cast.all.includes(e.id) && e.type === 'location');
    const props = bible.filter((e) => cast.all.includes(e.id) && e.type === 'object').map((e) => e.name);

    const desc = (shot.subjectDescription || shot.action || '').trim();
    const holes = stillImageHoles(desc);
    const camera = [shot.shotFraming ? SIZE_WORD[shot.shotFraming] : null, shot.cameraAngle, shot.focalLength].filter(Boolean).join(' · ');

    const parts: string[] = [];
    parts.push(`WORKING ON STORYBOARD SHOT ${label}${scene ? ` — Sc.${num ?? '?'} ${scene.heading}` : ''}.`);
    parts.push(`This is ONE STILL IMAGE (a storyboard frame), not video. The screenplay itself is never changed from here — only this shot's "In frame" text (what the camera sees in this one frame).`);
    parts.push(`Current "In frame" text (what the image AI would get): "${desc || '(empty)'}"`);
    if (camera) parts.push(`Camera already chosen: ${camera}${args.directingStyle ? ` · directing style ${args.directingStyle}` : ''}. Don't re-describe framing/lens — the camera row handles it.`);
    if (holes.length) parts.push(`Words a still image can't show, found in it: ${holes.join(', ')}.`);
    const prev = sceneShots[idx - 1], next = sceneShots[idx + 1];
    if (prev) parts.push(`Shot before (${labelOf(idx - 1)}): ${clip(prev.subjectDescription || prev.action || '', 200)}`);
    if (next) parts.push(`Shot after (${labelOf(idx + 1)}): ${clip(next.subjectDescription || next.action || '', 200)}`);
    for (const c of ctx.characters) {
        const wear = c.looks.map((l) => `${l.deptLabel} ${l.name}${l.notes ? ` (${clip(l.notes, 120)})` : ''}`).join('; ');
        parts.push(`Character ${c.name}: ${c.profile ? clip(c.profile, 400) : '(no Bible description yet)'}${wear ? ` — wearing here: ${wear}` : ''}.`);
    }
    if (loc) parts.push(`Location: ${loc.name}${loc.description ? ` — ${clip(loc.description, 240)}` : ''}.`);
    if (props.length) parts.push(`Props in the shot: ${props.join(', ')}.`);
    if (sceneText) parts.push(`THE SCENE AS WRITTEN:\n${sceneText}`);
    parts.push(
        `HOW TO HELP: first find the holes — anything a still frame can't show (movement, time, thoughts, "familiar", "we see"), anything vague, anything that contradicts the scene or the Bible. Ask the director short questions when the intent is unclear. ` +
        `When you propose the new "In frame" text (what the camera sees — one frame), put ONLY that text in a fenced block that starts with \`\`\`picture and ends with \`\`\` — one frozen moment, concrete and visible, in the story's own visual language (not generic "cinematic" filler, no golden-hour/bokeh unless the story calls for it), 25–70 words, characters by name. The director sends it to the card with one click.`,
    );
    return { label, text: parts.join('\n') };
}

/** Pull the proposed picture description out of an AD reply (```picture … ```). */
export function extractPictureBlock(reply: string): string | null {
    const m = /```picture\s*\n?([\s\S]*?)```/i.exec(reply || '');
    const t = m?.[1]?.trim();
    return t ? t : null;
}

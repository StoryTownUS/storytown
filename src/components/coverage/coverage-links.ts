/* Coverage C13 (C8): the doors between Write and Coverage, by id.
   Write's side panel says "Shots live in Coverage" and links to Coverage on the scene the
   cursor is in; Coverage's "Edit in Write" goes the other way. */

import { sceneScripts } from '@/lib/coverage';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { Scene } from '@/lib/schema';

/** /coverage on the scene that holds script line `lineId` (else the first scene; else plain /coverage). */
export function coverageHrefForLine(scenes: Scene[], lines: ScreenplayLine[], lineId: string | null | undefined): string {
    const ordered = [...scenes].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
    const scripts = sceneScripts(ordered, lines);
    const hit = (lineId ? scripts.find((s) => s.lines.some((l) => l.id === lineId)) : undefined) ?? scripts[0];
    return hit ? `/coverage?scene=${encodeURIComponent(hit.sceneId)}` : '/coverage';
}

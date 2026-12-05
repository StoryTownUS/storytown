/* Shot plan Step 5: the where / how half of the setWhoIsOnLine tool (ad-tech-line-tools.ts). Thin: it calls the line menu's
   own actions (tech-line-actions setWhoIsOnLine / setStagingOnLine), ONE undo step; read-back = ad-read-backs-tech.ts. */
import type { ADToolResult } from './ad-types';
import type { TechPresence, TechStaging } from '@/lib/schema';
import { placeOfWords, stagingWords, stagingWordsProblem } from '@/lib/technical-script/staging';
import { useProjectStore } from '@/stores/project-store';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { lineWords, setStagingOnLine, setWhoIsOnLine, techSceneOf } from '@/components/coverage/tech-line-actions';

const unsaid = (t: string) => /^not said$/i.test(t);

/** `presence` null = who is on the line is not asked to change. */
export function stageOnLine(args: Record<string, unknown>, sceneId: string, lineId: string, person: { id: string; name: string }, presence: { state: TechPresence | null } | null): ADToolResult {
    const where = String(args.where ?? '').trim(), how = String(args.how ?? '').trim().toLowerCase();
    const place = where && !unsaid(where) ? placeOfWords(where) : null;
    if (where && !unsaid(where) && !place) return { ok: false, message: `"${where}" is not a place I can save: say it like "in the bed", "on the chair", "by the window".` };
    // everything is checked before the first change, so a refusal changes nothing
    if (presence && presence.state !== 'present') return { ok: false, message: `Where and how are for someone in the room: ${person.name} would not be. Nothing changed.` };
    const bad = stagingWordsProblem({ ...(how && !unsaid(how) ? { does: how as TechStaging['does'] } : {}), ...(place ? { place } : {}) }, (useProjectStore.getState().project?.bibleEntities ?? []).filter((e) => e.type === 'character').map((e) => e.name));
    if (bad) return { ok: false, message: `${bad[0].toUpperCase()}${bad.slice(1)}. Nothing changed.` };
    const line = coverageStep('Where someone is on a line', () => {
        if (presence) setWhoIsOnLine(sceneId, lineId, person.id, presence.state);
        const was = techSceneOf(sceneId).techLines.find((t) => t.id === lineId)?.staging?.find((s) => s.who === person.id);
        return setStagingOnLine(sceneId, lineId, person.id, {
            ...(how ? (unsaid(how) ? {} : { does: how as TechStaging['does'] }) : was?.does ? { does: was.does } : {}),
            ...(where ? (place ? { place } : {}) : was?.place ? { place: was.place } : {}),
        });
    });
    const saved = line.staging?.find((s) => s.who === person.id) ?? null;
    const words = saved ? stagingWords(saved) : '';
    return { ok: true, message: `${person.name} on ${lineWords(sceneId, lineId)}: ${words || 'the line does not say where or how'}.`, data: { sceneId, lineId, personId: person.id, staging: saved, words, ...presence } };
}

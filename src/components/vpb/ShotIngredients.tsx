/* ═══════════════════════════════════════════════════════════════
   Job 15 — the storyboard card's "Ingredients" section: every ingredient of the picture,
   plain text (owner panel style: words + numbers, no boxes, no switches). Clicking a name
   switches it off (dimmed + struck through) or back on — `setShotIngredient`, the SAME
   function the AD's setShotIngredient tool calls. Off is saved on the shot row by id.

   Already on the card before Job 15 (kept, not rebuilt): cast chips (+ ✕ take-off,
   orange override dot), Size/Angle/Lens pickers, the Prompt Composer paragraph box,
   "Prompt sent" on the take, the Blocking + "Sent:" lines (ShotBlockingWords).
   Props and the why line are shown here but have no switch: they are not sent with
   the Composer paragraph, so a switch would be a dead control.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { appToast } from '@/hooks/use-app-toast';
import { shotCast, cardCastIds, castTag, shotScriptText } from '@/lib/shot-bible-context';
import { lensName } from '@/lib/coverage/lens';
import { lightSentences } from '@/lib/shot-description/facts';
import { shotSentRefs } from '@/lib/coverage/shot-references';
import { shotPictureWords, shotWhyLines } from '@/components/coverage/coverage-actions';
import { setShotIngredient, isIngredientOn, castIngredientId, type FixedIngredient } from '@/lib/shot-ingredients';
import type { BibleEntity, ShotRow } from '@/lib/schema';

const NO_ENTITIES: BibleEntity[] = [];

/** THE click: same function as the AD tool. Loud on failure. */
export function clickIngredient(shotId: string, ingredientId: string, on: boolean): void {
    try {
        const r = setShotIngredient(shotId, ingredientId, on);
        appToast.info(r.message);
    } catch (e) {
        appToast.error('Could not switch this ingredient', e instanceof Error ? e.message : String(e), 'vpb-shot-ingredients');
    }
}

function safe<T>(fn: () => T, fallback: T): T {
    try { return fn(); } catch { return fallback; }
}

export default function ShotIngredients({ shotId, bare }: { shotId: string; /** Job 26: inside the card's fold — the fold row is the title. */ bare?: boolean }) {
    const row = useProjectStore((s) => s.project?.shotRows.find((r) => r.id === shotId)) as ShotRow | undefined;
    const project = useProjectStore((s) => s.project);
    const entities = useProjectStore((s) => s.project?.bibleEntities ?? NO_ENTITIES) as BibleEntity[];
    const lines = useScreenplayStore((s) => s.document?.lines);
    const [showPrompt, setShowPrompt] = React.useState(false);

    const read = React.useMemo(() => {
        if (!row || !project) return null;
        const scriptLines = lines ?? [];
        const cast = safe(() => shotCast(row, scriptLines, entities, project), null);
        const chars = (cast ? cardCastIds(cast) : [])
            .map((id) => entities.find((e) => e.id === id))
            .filter((e): e is BibleEntity => !!e && e.type === 'character');
        const sent = safe(() => shotSentRefs(shotId), null);
        const bg = sent?.refs.find((r) => r.kind === 'background')?.label.replace(/^background\s*/, '')
            || (sent?.staleWords ? sent.staleWords : '') || 'no 3D set view yet';
        const loc = row.locationId ? entities.find((e) => e.id === row.locationId)?.name : undefined;
        const scene = project.scenes.find((s) => s.id === row.sceneId);
        const set = loc ?? scene?.heading ?? 'no place yet';
        const lights = safe(() => lightSentences(shotPictureWords(shotId)?.promptText ?? ''), '') || 'none set';
        const props = (row.propIds ?? []).map((id) => entities.find((e) => e.id === id)?.name).filter(Boolean).join(', ');
        const why = row.sceneId ? safe(() => shotWhyLines(row.sceneId!).get(shotId) ?? '', '') : '';
        const script = safe(() => shotScriptText(row, scriptLines), '');
        return { cast, chars, bg, set, lights, props, why, script };
    }, [row, project, entities, lines, shotId]);

    if (!row || !read) return null;
    const lensOwn = !!row.focalLength && row.focalLength !== 'none' && row.cameraSetBy === 'user';

    const fixed: Array<{ id: FixedIngredient; name: string; value: string; own?: boolean }> = [
        { id: 'background', name: 'Background', value: read.bg },
        { id: 'set', name: 'Set', value: read.set },
        { id: 'lens', name: 'Lens', value: `${lensName(row.focalLength)} · Full frame`, own: lensOwn },
        { id: 'lights', name: 'Lights', value: read.lights },
        { id: 'script', name: 'Script line', value: read.script || 'no script line' },
    ];
    const paragraph = row.shotDescription?.text ?? '';
    const offCount = row.ingredientsOff?.length ?? 0;

    return (
        <div className="vpb-ingredients" data-shot-ingredients={shotId}>
            {!bare && (
                <div className="vpb-ingredients__title">
                    Ingredients{offCount ? <span className="vpb-ingredients__muted"> · {offCount} off</span> : null}
                </div>
            )}
            <div className="vpb-ingredients__row">
                <span className="vpb-ingredients__k">Cast {read.chars.length}</span>
                <span className="vpb-ingredients__v">
                    {read.chars.length === 0 && <span className="vpb-ingredients__muted">nobody in frame</span>}
                    {read.chars.map((e) => {
                        const iid = castIngredientId(e.id);
                        const on = isIngredientOn(row, iid);
                        return (
                            <button
                                key={e.id}
                                type="button"
                                className={`vpb-ingredients__name${on ? '' : ' is-off'}`}
                                data-ingredient={iid}
                                title={on ? read.cast?.inFrame.includes(e.id) ? `${e.name}: sent to the image model and named — click to leave it out` : `${e.name}: in the shot, not in its first frame — not sent with the start picture; used for a video made from Ingredients. Click to leave it out` : `${e.name}: off — click to put back`}
                                onClick={() => clickIngredient(shotId, iid, !on)}
                            >
                                {e.imageUrl && !e.imageUrl.startsWith('blob:') && <img src={e.imageUrl} alt="" className="vpb-ingredients__thumb" />}
                                {e.name}{read.cast ? castTag(read.cast, e.id) : ''}
                                {!on && <span className="vpb-cast-chip-own" title="This shot overrides the scene's default" />}
                            </button>
                        );
                    })}
                </span>
            </div>
            {fixed.map((f) => {
                const on = isIngredientOn(row, f.id);
                return (
                    <div key={f.id} className="vpb-ingredients__row">
                        <button
                            type="button"
                            className={`vpb-ingredients__k vpb-ingredients__name${on ? '' : ' is-off'}`}
                            data-ingredient={f.id}
                            title={on ? `${f.name}: goes to the image model — click to leave it out` : `${f.name}: off — click to put back`}
                            onClick={() => clickIngredient(shotId, f.id, !on)}
                        >
                            {f.name}
                            {(!on || f.own) && <span className="vpb-cast-chip-own" title="This shot overrides the scene's default" />}
                        </button>
                        <span className={`vpb-ingredients__v${on ? '' : ' is-off'}`}>{f.value}</span>
                    </div>
                );
            })}
            <div className="vpb-ingredients__row">
                <span className="vpb-ingredients__k">Props</span>
                <span className="vpb-ingredients__v">{read.props || 'none'} <span className="vpb-ingredients__muted">(not sent with the Composer paragraph)</span></span>
            </div>
            <div className="vpb-ingredients__row">
                <span className="vpb-ingredients__k">Why</span>
                <span className="vpb-ingredients__v">{read.why || '—'} <span className="vpb-ingredients__muted">(not sent)</span></span>
            </div>
            <div className="vpb-ingredients__row">
                <button type="button" className="vpb-ingredients__k vpb-ingredients__name" onClick={() => setShowPrompt((v) => !v)} aria-expanded={showPrompt}>
                    Prompt {showPrompt ? '▾' : '▸'}
                </button>
                {showPrompt
                    ? <span className="vpb-ingredients__v">{paragraph || <span className="vpb-ingredients__muted">no Prompt Composer paragraph yet</span>}</span>
                    : <span className="vpb-ingredients__v vpb-ingredients__muted">{paragraph ? `${paragraph.split(/\s+/).length} words` : 'not written'}</span>}
            </div>
        </div>
    );
}

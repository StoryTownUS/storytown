/* ═══════════════════════════════════════════════════════════════
   ComfyUILocalRecipes — Settings → ComfyUI → "Local recipes" sub-view
   (t_07f05153 JOB 2, scope add from Axon/the owner, 2026-10-13;
   restyled + regrouped t_fb47ecb4, 2026-10-13)

   ONE list of every /workflows recipe the Studio Bridge knows about,
   grouped Images / Video / Sound / Training. Per recipe: one compact card —
   title + Ready badge + Download on one row, one plain one-liner of what it
   does, a collapsed "N models · N GB ▸" disclosure (and same for add-ons)
   so the page doesn't sprawl on a 15" laptop. Models/add-ons are links to
   their official source, with grey file size.
   Everything is rendered FROM THE MANIFESTS — no text hard-coded per recipe
   (the one-liner table below is capability-keyed, not recipe-keyed, so a new
   recipe under an existing capability needs zero UI changes). A manifest can
   override the capability-keyed blurb with its own `uiBlurb` when the
   capability-level line doesn't fit it (e.g. Redux vs. plain instruct-edit).
   `uiNote` is an optional heads-up line under the blurb (e.g. training: "Heavy,
   better on a cloud GPU").

   Data sources:
   - GET /api/comfyui-workflows        → every recipe's manifest.json (unfiltered)
   - POST /api/comfyui-readiness       → per-recipe ready/missing, given comfyUrl
   - GET /api/comfyui-workflows/[id]   → download one recipe's zip
   - GET /api/comfyui-workflows/all    → download every recipe, zipped
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import '@/styles/comfy-local-recipes.css';
import { LoadingLine } from '@/components/ui/loading-line';

interface WireWorkflowManifest {
    id: string;
    capability: string;
    title?: string;
    description: string;
    uiBlurb?: string;
    uiNote?: string;
    version: string;
    outputs: Array<{ type: string }>;
    models?: Array<{ file: string; folder: string; url: string; sizeGB: number; license?: string }>;
    requiredNodes?: Array<{ name: string; url: string }>;
}

interface RecipeReadiness {
    recipeId: string;
    ready: boolean;
    missingModels: Array<{ file: string; folder: string; url: string; sizeGB: number }>;
    missingNodes: Array<{ name: string; url: string }>;
}

/** Plain film-crew-words one-liner, keyed by CAPABILITY (not recipe) — grows with
 *  the capability enum, never per-recipe. A manifest's own `uiBlurb` wins when
 *  present (for a recipe whose capability-level line doesn't match what it
 *  actually does, e.g. Redux under instruct-edit). Falls back further to the
 *  recipe's raw `description` so nothing is ever blank. */
const CAPABILITY_BLURB: Record<string, string> = {
    'text-to-image': 'Type a description, get a picture.',
    'image-edit': 'Change part of a picture with a text instruction.',
    'character-composite': 'Put a character into a new scene.',
    'character-angle': 'See the same character from a different camera angle.',
    'inpaint': 'Redraw just the part of the picture you paint over.',
    'upscale': 'Make a picture bigger and sharper, same content.',
    'remove-background': 'Cut the subject out onto a transparent background.',
    'outpaint': 'Extend the picture past its current edges.',
    'relight': 'Change the light on a shot without changing the scene.',
    'instruct-edit': 'Tell it what to change in plain words.',
    'storyboard-panels': 'Draw storyboard panels with the same character in every shot.',
    'text-to-video': 'Type a description, get a video clip.',
    'image-to-video': 'Turn a still picture into a moving clip.',
    'video-to-video': 'Restyle an existing clip.',
    'video-conditioning': 'Turn a rough 3D blocking pass into a styled shot.',
    'extend-video': 'Make an existing clip longer.',
    'motion-control': 'Drive a shot with a reference motion/performance.',
    'keyframed-start-end': 'Give it a first and last frame; it fills in the motion between.',
    'keyframed-multi': 'Give it a first, middle and last frame for a more controlled move.',
    'text-to-speech': 'Type a line, get a spoken voice clip.',
    'voice-clone': 'Clone a voice from a sample and make it say something new.',
    'sound-effects': 'Describe a sound, get an effect clip.',
    'music-generation': 'Describe a mood, get a music clip.',
    'lipsync': "Make a face's mouth match a given audio track.",
    'performance-transfer': 'Transfer a performance (motion/expression) from one clip onto another.',
    'video-lipsync': 'Animate a still face to speak along with an audio clip.',
    'text-to-audio': 'Type a description, get a sound/speech/music clip.',
    'video-two-stage-hires': 'Higher-resolution two-pass video render.',
    'lora-training': 'Train a reusable custom look/character from a small set of your own images.',
};

type RecipeGroup = 'Images' | 'Video' | 'Sound' | 'Training' | 'Other';

const CAPABILITY_GROUP: Record<string, RecipeGroup> = {
    'text-to-image': 'Images', 'image-edit': 'Images', 'character-composite': 'Images',
    'character-angle': 'Images', 'inpaint': 'Images', 'upscale': 'Images',
    'remove-background': 'Images', 'outpaint': 'Images', 'relight': 'Images', 'instruct-edit': 'Images', 'storyboard-panels': 'Images',
    'text-to-video': 'Video', 'image-to-video': 'Video', 'video-to-video': 'Video',
    'video-conditioning': 'Video', 'extend-video': 'Video', 'motion-control': 'Video',
    'keyframed-start-end': 'Video', 'keyframed-multi': 'Video', 'video-lipsync': 'Video',
    'video-two-stage-hires': 'Video',
    'text-to-speech': 'Sound', 'voice-clone': 'Sound', 'sound-effects': 'Sound',
    'music-generation': 'Sound', 'lipsync': 'Sound', 'performance-transfer': 'Sound',
    'text-to-audio': 'Sound',
    'lora-training': 'Training',
};

const GROUP_ORDER: RecipeGroup[] = ['Images', 'Video', 'Sound', 'Training', 'Other'];

function groupFor(manifest: WireWorkflowManifest): RecipeGroup {
    if (CAPABILITY_GROUP[manifest.capability]) return CAPABILITY_GROUP[manifest.capability];
    // Fall back to the recipe's declared output type when the capability itself
    // isn't in the table yet (new capability, not yet categorized above).
    if (manifest.outputs?.some(o => o.type === 'audio')) return 'Sound';
    if (manifest.outputs?.some(o => o.type === 'video')) return 'Video';
    if (manifest.outputs?.some(o => o.type === 'image')) return 'Images';
    return 'Other';
}

function sizeLabel(sizeGB: number): string {
    return sizeGB >= 1 ? `${sizeGB.toFixed(1)} GB` : `${Math.round(sizeGB * 1000)} MB`;
}

function totalSizeGB(models: WireWorkflowManifest['models']): number {
    return (models || []).reduce((sum, m) => sum + (m.sizeGB || 0), 0);
}

async function downloadBlob(url: string, filename: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
}

interface ComfyUILocalRecipesProps {
    /** The user's current ComfyUI address (Settings → ComfyUI, same field as the connection test above). */
    comfyUrl?: string;
    /** Optional access token for a remote/public ComfyUI (t_e4209a44) — same Settings row. */
    comfyToken?: string;
}

export default function ComfyUILocalRecipes({ comfyUrl, comfyToken }: ComfyUILocalRecipesProps) {
    const [manifests, setManifests] = useState<WireWorkflowManifest[] | null>(null);
    const [readiness, setReadiness] = useState<Record<string, RecipeReadiness> | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [readinessError, setReadinessError] = useState<string | null>(null);
    const [downloadingAll, setDownloadingAll] = useState(false);

    useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const res = await fetch('/api/comfyui-workflows');
                const data = await res.json();
                if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
                if (alive) setManifests(data.manifests || []);
            } catch (err) {
                if (alive) setLoadError(err instanceof Error ? err.message : String(err));
            }
        })();
        return () => { alive = false; };
    }, []);

    useEffect(() => {
        if (!comfyUrl) { setReadiness(null); return; }
        let alive = true;
        setReadinessError(null);
        (async () => {
            try {
                const res = await fetch('/api/comfyui-readiness', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ comfyUrl, comfyToken }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
                if (!alive) return;
                const byId: Record<string, RecipeReadiness> = {};
                for (const r of (data.recipes || []) as RecipeReadiness[]) byId[r.recipeId] = r;
                setReadiness(byId);
            } catch (err) {
                if (alive) { setReadinessError(err instanceof Error ? err.message : String(err)); setReadiness(null); }
            }
        })();
        return () => { alive = false; };
    }, [comfyUrl, comfyToken]);

    const grouped = useMemo(() => {
        const groups: Record<RecipeGroup, WireWorkflowManifest[]> = { Images: [], Video: [], Sound: [], Training: [], Other: [] };
        for (const m of manifests || []) groups[groupFor(m)].push(m);
        return groups;
    }, [manifests]);

    const readyCount = useMemo(() => {
        if (!manifests || !readiness) return null;
        return manifests.filter(m => readiness[m.id]?.ready).length;
    }, [manifests, readiness]);

    if (loadError) {
        return <div className="settings-local-recipes-error">Couldn&apos;t load the recipe list: {loadError}</div>;
    }
    if (!manifests) {
        return <div className="settings-local-recipes-loading"><LoadingLine text="Loading recipes…" /></div>;
    }
    if (manifests.length === 0) {
        return <div className="settings-local-recipes-empty">No recipes installed yet — render-dev hasn&apos;t added any to /workflows.</div>;
    }

    return (
        <div className="settings-local-recipes">
            <div className="settings-local-recipes-header">
                <span className="settings-local-recipes-count">
                    {comfyUrl ? `Your ComfyUI: ${comfyUrl}` : `${manifests.length} recipe${manifests.length !== 1 ? 's' : ''}`}
                    {comfyUrl && readyCount !== null && (
                        <> · <span className="settings-local-recipes-count-ready">{readyCount} of {manifests.length} ready</span></>
                    )}
                </span>
                {!comfyUrl && (
                    <span className="settings-local-recipes-hint">Enter your ComfyUI address above to see what&apos;s ready on your box.</span>
                )}
                {readinessError && (
                    <span className="settings-local-recipes-hint settings-local-recipes-hint-err">{readinessError}</span>
                )}
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={downloadingAll}
                    onClick={async () => {
                        setDownloadingAll(true);
                        try {
                            await downloadBlob('/api/comfyui-workflows/all', 'storytown-comfyui-recipes.zip');
                        } catch (err) {
                            // eslint-disable-next-line no-console
                            console.warn('[comfyui recipes] download-all failed:', err);
                        } finally {
                            setDownloadingAll(false);
                        }
                    }}
                >
                    {downloadingAll ? 'Zipping…' : 'Download all recipes'}
                </Button>
            </div>

            {GROUP_ORDER.map(group => (
                grouped[group].length > 0 && (
                    <div key={group} className="settings-local-recipes-group">
                        <div className="settings-local-recipes-group-label">{group}</div>
                        {grouped[group].map(m => {
                            const r = readiness?.[m.id];
                            const blurb = m.uiBlurb || CAPABILITY_BLURB[m.capability] || m.description;
                            const modelCount = m.models?.length ?? 0;
                            const nodeCount = m.requiredNodes?.length ?? 0;
                            const modelsGB = totalSizeGB(m.models);
                            return (
                                <div key={m.id} className="settings-local-recipe-card">
                                    <div className="settings-local-recipe-title-row">
                                        <span className="settings-local-recipe-title">{m.title || m.id}</span>
                                        {comfyUrl && readiness && (
                                            r?.ready
                                                ? <Badge variant="outline" className="settings-local-recipe-badge-ready">Ready ✅</Badge>
                                                : <Badge variant="outline" className="settings-local-recipe-badge-missing">Needs setup</Badge>
                                        )}
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            className="settings-local-recipe-download-btn"
                                            onClick={() => downloadBlob(`/api/comfyui-workflows/${encodeURIComponent(m.id)}`, `${m.id}.zip`)}
                                        >
                                            Download
                                        </Button>
                                    </div>

                                    <div className="settings-local-recipe-blurb">{blurb}</div>
                                    {m.uiNote && <div className="settings-local-recipe-note">{m.uiNote}</div>}

                                    {modelCount > 0 && (
                                        <details className="settings-local-recipe-disclosure">
                                            <summary className="settings-local-recipe-disclosure-summary">
                                                <span className="settings-local-recipe-disclosure-arrow">▸</span>
                                                {modelCount} model{modelCount !== 1 ? 's' : ''} · {sizeLabel(modelsGB)}
                                            </summary>
                                            <ul className="settings-local-recipe-list">
                                                {m.models!.map(model => {
                                                    const missing = r?.missingModels?.some(mm => mm.file === model.file);
                                                    return (
                                                        <li key={model.file} className="settings-local-recipe-list-item">
                                                            <a
                                                                href={model.url}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className={`settings-local-recipe-link ${missing ? 'settings-local-recipe-link-missing' : ''}`}
                                                                title={model.license || ''}
                                                            >
                                                                {model.file}
                                                            </a>
                                                            <span className="settings-local-recipe-size">{sizeLabel(model.sizeGB)}</span>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </details>
                                    )}

                                    {nodeCount > 0 && (
                                        <details className="settings-local-recipe-disclosure">
                                            <summary className="settings-local-recipe-disclosure-summary">
                                                <span className="settings-local-recipe-disclosure-arrow">▸</span>
                                                {nodeCount} add-on{nodeCount !== 1 ? 's' : ''}
                                            </summary>
                                            <ul className="settings-local-recipe-list">
                                                {m.requiredNodes!.map(pack => {
                                                    const missing = r?.missingNodes?.some(mn => mn.name === pack.name);
                                                    return (
                                                        <li key={pack.name} className="settings-local-recipe-list-item">
                                                            <a
                                                                href={pack.url}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className={`settings-local-recipe-link ${missing ? 'settings-local-recipe-link-missing' : ''}`}
                                                            >
                                                                {pack.name}
                                                            </a>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </details>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )
            ))}
        </div>
    );
}

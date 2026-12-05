'use client';
/** The Story Bible's "LoRAs" group (owner 2026-11-19, docs/ad/project-loras.md): this project's trained LoRAs — name,
 *  what it learns, kept versions + the one in use, trigger word, "Use on new shots", Train / Train more, + New LoRA
 *  (= "What do you want to train?", TrainKindMenu — the first screen of training; Train / Train more skip it).
 *  Same list in Settings → Training (`ProjectLorasList`). Buttons call lib/project-lora — the SAME functions as the
 *  AD's newProjectLora / setProjectLora / openTraining. Pro: on Free the list is read-only with one plain Pro line. */
import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { openTrainKindMenu } from './TrainKindHost';
import { TrainKindMenu, type TrainKindMenuProps } from './TrainKindMenu';
import { useAuth } from '@/lib/auth';
import { planFor, PLAN_READ_ERROR_LINE } from '@/lib/plans';
import { beginPageSwitch, goToPage, runWithLoader } from '@/components/ui/page-loader';
import { LoadingLine } from '@/components/ui/loading-line';
import { useProjectStore } from '@/stores/project-store';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import EmptyState from '@/components/ui/EmptyState';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import { StSelect } from '@/components/ui/select';
import { appToast } from '@/hooks/use-app-toast';
import type { BibleEntity, Scene } from '@/lib/schema';
import {
    createProjectLora, installLoraVersion, loraKindWords, loraOf, projectLoras, setLoraUse, setLoraVersion, trainingHref, versionInUse,
    type LoraUse,
} from '@/lib/project-lora';
import { useProjectStillLoading } from '@/hooks/use-project-hydration';

export const LORA_PRO_LINE = 'Training LoRAs is part of the Pro plan — Settings → Plan.';
const EMPTY: BibleEntity[] = [];
const EMPTY_SCENES: Scene[] = [];

export interface ProjectLorasViewProps {
    entries: readonly BibleEntity[];
    scenes: readonly Scene[];
    paid: boolean;
    onCreate: TrainKindMenuProps['onCreate'];
    onVersion: (id: string, step: number) => void;
    onUse: (id: string, use: LoraUse) => void;
    onInstall: (id: string) => void;
    /** Set (Settings → Training) = "+ New LoRA" opens the menu OUTSIDE this list (TrainKindHost) — Settings closes. */
    onAdd?: () => void;
}

const useValue = (e: BibleEntity) => { const u = loraOf(e).useOn; return !u ? 'off' : u === 'all' ? 'all' : `scenes:${u.sceneIds.join(',')}`; };

/** Store-free (tests render it). */
export function ProjectLorasView(props: ProjectLorasViewProps) {
    const [adding, setAdding] = useState(false);
    const scenes = [...props.scenes].sort((a, b) => a.order - b.order);
    const sceneNo = (id: string) => scenes.findIndex((s) => s.id === id) + 1;
    return (
        <div className="flex flex-col gap-2" data-project-loras="">
            {!props.paid && <div className="text-muted-foreground" data-lora-pro-line="">{LORA_PRO_LINE}</div>}
            {/* owner 2026-11-20: the empty picture looked like the button but did nothing and pushed the real one off screen → the button sits IN the empty state */}
            {props.entries.length === 0 && (
                <div className="flex items-center justify-between gap-3 py-1" data-lora-empty="">
                    <span className="text-muted-foreground">No LoRAs yet.</span>
                    {props.paid && <Button size="sm" onClick={() => (props.onAdd ? props.onAdd() : setAdding(true))} data-lora-add="">+ New LoRA</Button>}
                </div>
            )}
            {props.entries.map((e) => {
                const l = loraOf(e);
                const v = versionInUse(e);
                const u = useValue(e);
                const multi = u.startsWith('scenes:') && u.split(',').length > 1;
                return (
                    <div key={e.id} className="flex flex-col gap-1 border-t pt-2" data-lora-entry={e.id}>
                        <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">{e.name}</span>
                            {props.paid && <Link className="st-btn" href={trainingHref(e)} onClick={() => beginPageSwitch(trainingHref(e))} data-lora-train={e.id}>{l.versions.length ? 'Train more' : 'Train'}</Link>}
                        </div>
                        <div className="text-muted-foreground">Learns: {loraKindWords(l)}{l.trigger ? <> · trigger <span className="font-mono">{l.trigger}</span></> : null}</div>
                        <label className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Version</span>
                            {l.versions.length
                                ? <StSelect variant="text" value={String(v?.step ?? '')} disabled={!props.paid} aria-label={`${e.name} version in use`}
                                    onChange={(ev) => props.onVersion(e.id, Number(ev.target.value))}>
                                    {l.versions.map((x) => <option key={x.path + x.step} value={String(x.step)}>{x.name} · step {x.step}{x === v ? ' (in use)' : ''}</option>)}
                                </StSelect>
                                : <span className="text-muted-foreground">not trained yet</span>}
                        </label>
                        {v && !v.gpuFile && props.paid && (
                            <div className="flex items-center justify-between gap-2" data-lora-not-on-gpu={e.id}>
                                <span className="text-muted-foreground">Not on your GPU yet</span>
                                <Button size="sm" variant="ghost" className="h-5 px-1.5 text-xs" onClick={() => props.onInstall(e.id)}>Install it</Button>
                            </div>
                        )}
                        <label className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Use on new shots</span>
                            <StSelect variant="text" value={u} disabled={!props.paid} aria-label={`${e.name} use on new shots`}
                                onChange={(ev) => {
                                    const val = ev.target.value;
                                    props.onUse(e.id, val === 'off' || val === 'all' ? val : { sceneIds: val.slice('scenes:'.length).split(',') });
                                }}>
                                <option value="off">Off</option>
                                <option value="all">All GPU shots</option>
                                {multi && <option value={u}>GPU shots in scenes {u.slice(7).split(',').map(sceneNo).join(', ')}</option>}
                                {scenes.map((s, i) => <option key={s.id} value={`scenes:${s.id}`}>GPU shots in scene {i + 1}</option>)}
                            </StSelect>
                        </label>
                    </div>
                );
            })}
            {props.paid && props.entries.length > 0 && <Button size="sm" className="self-start" onClick={() => (props.onAdd ? props.onAdd() : setAdding(true))} data-lora-add="">+ New LoRA</Button>}
            <Dialog open={adding} onOpenChange={setAdding}>
                <DialogContent className="train-menu-window z-[2000000] p-5">
                    <DialogTitle className="sr-only">What do you want to train?</DialogTitle>
                    {adding && <TrainKindMenu onCancel={() => setAdding(false)}
                        onCreate={async (n, k, a) => { const err = await props.onCreate(n, k, a); if (!err) setAdding(false); return err; }} />}
                </DialogContent>
            </Dialog>
        </div>
    );
}

const loud = (r: { ok: boolean; error?: string }) => { if (!r.ok) appToast.error(r.error ?? 'That did not work.'); return r.ok ? null : r.error ?? 'failed'; };

/** The menu's "Add and train": make the entry (loud on failure), then straight on to the studio. Used by the list AND
 *  TrainKindHost (the menu opened from Settings). */
export function useCreateProjectLora(): TrainKindMenuProps['onCreate'] {
    const router = useRouter();
    // create → page switch inside ONE wait: one continuous horse, never a flash of the old page in between
    return (n, k, a) => runWithLoader('Creating the LoRA…', async () => {
        const r = await createProjectLora(n, k, a);
        if (!r.ok) return loud(r);
        // straight on to the shared steps (upload → captions → train); Settings closes so the page is seen
        void import('@/stores/pipeline-ui-store').then((m) => m.usePipelineUIStore.getState().setShowSettings(false));
        goToPage(router, trainingHref(r.entry));
        return null;
    });
}

/** Connected list: the open project's LoRA entries + the plan. Every failure is loud (toast), never a quiet no-op. */
export function ProjectLorasList({ onAdd }: { onAdd?: () => void } = {}) {
    const { tier, proStorageGb, planKnown, tierError } = useAuth();
    const paid = planFor(tier, proStorageGb).trainingStudio;
    const project = useProjectStore((s) => s.project);
    const entries = projectLoras(project);
    const onCreate = useCreateProjectLora();
    const projectLoading = useProjectStillLoading();
    // not read yet = waiting (never a hidden Train / + New LoRA); a failed read = said plainly
    if (!planKnown) return <LoadingLine text="Reading your plan…" />;
    if (projectLoading) return <LoadingLine text="Opening your project…" />; // never "No LoRAs yet." before the project is read
    return (<>
        {tierError && !paid && <p role="alert" className="text-xs" style={{ color: 'var(--destructive, #ef4444)', margin: '0 0 6px' }}>{PLAN_READ_ERROR_LINE}.</p>}
        <ProjectLorasView entries={entries.length ? entries : EMPTY} scenes={project?.scenes ?? EMPTY_SCENES} paid={paid} onAdd={onAdd}
            onCreate={onCreate}
            onVersion={(id, step) => void setLoraVersion(id, step).then(loud)}
            onUse={(id, use) => void setLoraUse(id, use).then(loud)}
            onInstall={(id) => void installLoraVersion(id).then((r) => { if (r.ok) appToast.success(`The ${r.entry.name} LoRA is on your GPU.`); else loud(r); })} />
    </>);
}

/** The Story Bible dock's "LoRAs" button (owner 2026-11-20: was a floating box over the zoom controls). Same look as
 *  Script / Mood Board; the list opens in the app's Popover above the dock. */
export default function ProjectLorasDockButton({ defaultOpen }: { defaultOpen?: boolean }) {
    const count = useProjectStore((s) => projectLoras(s.project).length);
    const [open, setOpen] = useState(!!defaultOpen);
    const stop = (e: React.SyntheticEvent) => e.stopPropagation(); // the studio pans / zooms on these (React events cross the portal)
    return (
        <Popover defaultOpen={defaultOpen} open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button type="button" className="bible-dock-mood-btn" data-bible-loras="">
                    <IconlyHoverIcon gif={ICONLY_PICKS.change.gif} png={ICONLY_PICKS.change.png} size={16} />
                    {count > 0 ? `LoRAs · ${count}` : 'LoRAs'}
                </button>
            </PopoverTrigger>
            {/* no DOM (static-markup tests) = render in place; the app portals like every popover */}
            <PopoverContent side="top" align="end" sideOffset={14} portal={typeof document !== 'undefined'}
                className="st-ctx z-[400] w-80 max-h-[60vh] overflow-y-auto p-3 text-xs" data-bible-loras-panel=""
                onMouseDown={stop} onWheel={stop} onClick={stop} onContextMenu={stop}>
                <ProjectLorasList onAdd={() => { setOpen(false); openTrainKindMenu(); }} />
            </PopoverContent>
        </Popover>
    );
}

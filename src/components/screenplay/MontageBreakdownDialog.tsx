'use client';

/* ═══════════════════════════════════════════════════════════════
   MontageBreakdownDialog — v1.20 Film Spell-Check "Break into scenes"

   The AI proposes one heading per moment (a real place + time) with the writer's own
   sentences under each. The writer edits any heading or text, answers the AI's questions
   by editing, then Accepts. Nothing in the script changes until Accept.
   ═══════════════════════════════════════════════════════════════ */

import { offerFromBody, saySwitched } from '@/lib/llm/brain-offer';
import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { fetchAI, recordUsageFromResponse } from '@/lib/fetchAI';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { appToast } from '@/hooks/use-app-toast';
import { type MontageProposal, proposalProblems, isVaguePlace } from '@/lib/montage';
import '@/styles/montage.css';

export interface MontageRequest {
    lineId: string;
    heading: string;
    title: string;
    paragraph: string;
    before?: string;
    after?: string;
    context?: string;
}

export function MontageBreakdownDialog({ request, onClose, onAccept }: {
    request: MontageRequest | null;
    onClose: () => void;
    /** returns true when the script was updated */
    onAccept: (req: MontageRequest, p: MontageProposal) => boolean;
}) {
    const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
    const [error, setError] = useState('');
    const [p, setP] = useState<MontageProposal | null>(null);
    const [wordsChanged, setWordsChanged] = useState(false);

    const ask = React.useCallback(async (req: MontageRequest) => {
        setStatus('loading'); setError(''); setP(null);
        try {
            const res = await fetchAI('/api/montage-breakdown', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...req, llmKeys: getLLMKeyBag(), brain: getSelectedBrain() }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                // ai-switch-offer: the AI can't answer → the pop-up ([Use X] asks again on that brain); the dialog says it too.
                const said = offerFromBody(data, 'Could not break the montage into scenes', () => { void ask(req); });
                if (said) { setError(said); setStatus('error'); return; }
                throw new Error(data?.error || `HTTP ${res.status}`);
            }
            recordUsageFromResponse(data);
            saySwitched(data);
            for (const u of (data._usageExtra ?? []) as unknown[]) if (u) recordUsageFromResponse({ _usage: u });
            setP(data.proposal); setWordsChanged(!!data.wordsChanged); setStatus('ready');
            if (data.suggestError) appToast.error('No place ideas this time — name the place yourself', String(data.suggestError), 'Film Spell-Check');
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            setError(msg); setStatus('error');
            appToast.error('Could not break the montage into scenes', msg, 'Film Spell-Check');
        }
    }, []);

    useEffect(() => { if (request) void ask(request); else { setStatus('idle'); setP(null); } }, [request, ask]);

    const edit = (i: number, patch: Partial<MontageProposal['moments'][number]>) =>
        setP((cur) => cur ? { ...cur, moments: cur.moments.map((m, k) => (k === i ? { ...m, ...patch } : m)) } : cur);
    const remove = (i: number) => setP((cur) => cur ? { ...cur, moments: cur.moments.filter((_, k) => k !== i) } : cur);
    const add = () => setP((cur) => cur ? { ...cur, moments: [...cur.moments, { heading: 'EXT. ', action: '' }] } : cur);
    const problems = p ? proposalProblems(p) : [];

    return (
        <Dialog open={!!request} onOpenChange={(o) => { if (!o) onClose(); }}>
            <DialogContent className="mtg-dialog max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Break the montage into scenes</DialogTitle>
                    <DialogDescription>
                        A montage isn&rsquo;t a place. Each moment gets its own heading — where the camera goes and when — so it
                        can be shot, scheduled and given a location. Edit anything, then Accept. Your script only changes when you do.
                    </DialogDescription>
                </DialogHeader>

                {status === 'loading' && <div className="mtg-status">Reading the montage…</div>}
                {status === 'error' && (
                    <div className="mtg-status mtg-status--error">
                        {error} <button type="button" className="spe-story-day-btn" onClick={() => request && ask(request)}>Try again</button>
                    </div>
                )}

                {status === 'ready' && p && (
                    <div className="mtg-body">
                        <div className="mtg-script-line">BEGIN MONTAGE &ndash;{' '}
                            <input className="mtg-title" value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} aria-label="Montage title" />
                        </div>
                        {p.moments.map((m, i) => (
                            <div key={i} className="mtg-moment">
                                <div className="mtg-heading-row">
                                    <span className="mtg-dash">--</span>
                                    <input className="mtg-heading" value={m.heading}
                                        onChange={(e) => edit(i, { heading: e.target.value.toUpperCase() })}
                                        aria-label={`Moment ${i + 1} heading`} />
                                    <button type="button" className="mtg-x" title="Remove this moment (its words go nowhere — move them first)" onClick={() => remove(i)}>×</button>
                                </div>
                                {m.question && (
                                    <div className="mtg-question">
                                        <div className="mtg-question-text">
                                            <span>AI asks:</span> {m.question}
                                            {!isVaguePlace(m.heading) && (
                                                <button type="button" className="mtg-ok" onClick={() => edit(i, { question: undefined, suggestions: undefined })}>Got it</button>
                                            )}
                                        </div>
                                        {!!m.suggestions?.length && (
                                            <div className="mtg-picks" role="group" aria-label={`Places for moment ${i + 1}`}>
                                                {m.suggestions.map((s) => (
                                                    <button key={s} type="button" className={`mtg-pick${s === m.heading ? ' is-on' : ''}`}
                                                        title="Use this heading (you can still edit it)"
                                                        onClick={() => edit(i, { heading: s, question: undefined, suggestions: undefined })}>{s}</button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                                <textarea className="mtg-action" value={m.action} rows={Math.max(2, Math.ceil(m.action.length / 80))}
                                    onChange={(e) => edit(i, { action: e.target.value })} aria-label={`Moment ${i + 1} action`} />
                            </div>
                        ))}
                        <button type="button" className="spe-story-day-btn mtg-add" onClick={add}>+ Add a moment</button>
                        <div className="mtg-script-line">END MONTAGE</div>
                        {wordsChanged && (
                            <div className="mtg-warn">The AI changed some of your words. Check each moment — your original paragraph is below.</div>
                        )}
                        <details className="mtg-original"><summary>Your original paragraph</summary><p>{request?.paragraph}</p></details>
                        {problems.length > 0 && <ul className="mtg-problems">{problems.map((x) => <li key={x}>{x}</li>)}</ul>}
                    </div>
                )}

                <DialogFooter>
                    <button type="button" className="spe-story-day-btn" onClick={onClose}>Cancel</button>
                    <button type="button" className="spe-story-day-btn is-primary"
                        disabled={status !== 'ready' || !p || problems.length > 0}
                        onClick={() => { if (request && p && onAccept(request, p)) onClose(); }}>
                        Accept — write it in the script
                    </button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

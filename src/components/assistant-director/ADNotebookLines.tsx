'use client';
/* ADNotebookLines — AD-M2a: the app's own lines under an AD reply for its notebooks.
   • "Saved to the production book: '…' · Undo"  /  "Saved to Pyotr's notes: '…' · Undo"
     (Undo = move that line to the archive; never a delete).
   • "Add to your director sheet: '…'? · Yes · No" (Yes saves it, author 'director'; No saves nothing).
   Built from the TOOL RESULT (ADTurn.notebookMemo, set by ad-loop recordStep), never from the AI's words.
   The buttons call the SAME functions as the AD's tools (ad-notebooks.ts). Plain text, minimal.
   AD-M2b F1: the answer is kept WITH the turn (notebookMemo.answer → browser save + cloud row), so a reload
   shows "Added" / "Not added", never "Yes · No" again; with no stored answer, a line already on the director
   sheet reads "Added" too (and a second Yes is refused by the save itself). */

import { useState } from 'react';
import { useADConversationStore, type ADTurn } from '@/stores/ad-conversation-store';
import type { ADNotebookMemo } from '@/lib/assistant-director/ad-types';
import { useADNotebookStore, sameLineText, type NotebookLine, type NotebookResult } from '@/lib/assistant-director/ad-notebooks';

/** The notebook lines that belong under the reply at `index`: those of the work steps since the last message. */
export function notebookMemosFor(turns: readonly ADTurn[], index: number): ADNotebookMemo[] {
    const out: ADNotebookMemo[] = [];
    for (let j = index - 1; j >= 0; j--) {
        const t = turns[j];
        if (!t.step && !t.hidden) break;
        if (t.notebookMemo) out.unshift(t.notebookMemo);
    }
    return out;
}

/** The words of one line (plain; the buttons follow). */
export function memoWords(m: ADNotebookMemo): string {
    return m.kind === 'saved' ? `Saved to ${m.where}: '${m.text}'` : `Add to your director sheet: '${m.text}'?`;
}

type ProposalMemo = Extract<ADNotebookMemo, { kind: 'propose' }>;

/** What a proposal line shows: its stored answer, else this session's answer, else "Added" when the line is
 *  already on the director sheet, else the question. */
export function proposalStatus(
    memo: ProposalMemo, answered: Record<string, 'yes' | 'no'>, lines: readonly NotebookLine[],
): 'added' | 'not-added' | 'ask' {
    if (memo.answer) return memo.answer;
    const a = answered[memo.id];
    if (a) return a === 'yes' ? 'added' : 'not-added';
    if (lines.some((l) => l.notebook === 'director' && sameLineText(l.text, memo.text))) return 'added';
    return 'ask';
}

/** Yes / No on a proposal: the ONE door (answerDirectorProposal), then the answer is kept with its turn. */
export async function answerProposal(memo: ProposalMemo, a: 'yes' | 'no'): Promise<NotebookResult<object>> {
    const [{ answerDirectorProposal }, { currentNotebookScope }] = await Promise.all([
        import('@/lib/assistant-director/ad-notebooks'),
        import('@/lib/assistant-director/ad-notebook-tools'),
    ]);
    const r = await answerDirectorProposal(memo.id, memo.text, a, await currentNotebookScope());
    if (r.ok) useADConversationStore.getState().setProposalAnswer(memo.id, a === 'yes' ? 'added' : 'not-added');
    return r;
}

const line: React.CSSProperties = { marginTop: 6, fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 6 };
const link: React.CSSProperties = { font: 'inherit', fontSize: 12, padding: 0, background: 'none', border: 'none', color: 'var(--foreground)', textDecoration: 'underline', cursor: 'pointer' };
const err: React.CSSProperties = { fontSize: 12, color: 'var(--accent-red)' };

function MemoLine({ memo }: { memo: ADNotebookMemo }) {
    const archived = useADNotebookStore((s) => memo.kind === 'saved' && s.archivedIds.includes(memo.lineId));
    const status = useADNotebookStore((s) => (memo.kind === 'propose' ? proposalStatus(memo, s.answered, s.lines) : null));
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    const act = async (fn: () => Promise<{ ok: boolean; reason?: string }>) => {
        setBusy(true); setProblem(null);
        try {
            const r = await fn();
            if (!r.ok) setProblem(r.reason ?? 'It did not work.');
        } catch (e) {
            setProblem(e instanceof Error ? e.message : String(e));
        } finally {
            setBusy(false);
        }
    };
    const undo = () => act(async () => {
        if (memo.kind !== 'saved') return { ok: true };
        const { archiveNotebookLine } = await import('@/lib/assistant-director/ad-notebooks');
        return archiveNotebookLine(memo.lineId);
    });
    const answer = (a: 'yes' | 'no') => act(async () => (memo.kind === 'propose' ? answerProposal(memo, a) : { ok: true }));

    return (
        <div className="ad-notebook-line">
            <div style={line}>
                <span>{memoWords(memo)}</span>
                {memo.kind === 'saved' && (archived
                    ? <span>· Undone (moved to the archive)</span>
                    : <>· <button type="button" style={link} disabled={busy} onClick={() => void undo()}>Undo</button></>)}
                {memo.kind === 'propose' && (status === 'added' ? <span>· Added</span>
                    : status === 'not-added' ? <span>· Not added</span>
                    : <>
                        · <button type="button" style={link} disabled={busy} onClick={() => void answer('yes')}>Yes</button>
                        · <button type="button" style={link} disabled={busy} onClick={() => void answer('no')}>No</button>
                    </>)}
            </div>
            {problem && <div role="alert" style={err}>{problem}</div>}
        </div>
    );
}

/** The notebook lines under one reply (nothing when the reply saved nothing). */
export function ADNotebookLines({ memos }: { memos: readonly ADNotebookMemo[] }) {
    if (memos.length === 0) return null;
    return <>{memos.map((m) => <MemoLine key={m.kind === 'saved' ? m.lineId : m.id} memo={m} />)}</>;
}

/** A failed notebook load, said plainly (the message went without the notebooks). */
export function ADNotebookError() {
    const error = useADNotebookStore((s) => (s.status === 'error' ? s.error : null));
    if (!error) return null;
    return (
        <div role="alert" style={{ ...err, padding: '4px 0' }}>
            The AD&apos;s notebooks could not be opened ({error}). It is working without its notes for now.
        </div>
    );
}

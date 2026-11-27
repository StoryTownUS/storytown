'use client';

/* Settings → Authorship (Authorship Phase 1 step 8; mockup ~/StoryTown/internal/mockups/authorship-v1.html §B).
 * Plain text + numbers, no boxes (owner's DaVinci rule). Reads `authorshipStatus` — the same function the AD's
 * tool will call. The wipe warning is the owner's wording: honest about what clearing browser data does.
 * "Check record" runs the same check as the open verifier; a failure is shown here AND in the Bell. */

import { useCallback, useEffect, useState } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { currentAuthorshipStatus, type AuthorshipStatus } from '@/lib/authorship/app/status';
import { reasonWords } from '@/lib/authorship/app/flash';
import { BitcoinHover } from '@/components/authorship/BitcoinFlash';
import { CREDIT_MAX, creditOf, creditProblem, saveCredit, currentCredit } from '@/lib/authorship/app/credit';
import { useAuth } from '@/lib/auth';
import { makeProofForProject } from '@/hooks/use-authorship-capture';
import { isPersonalMode } from '@/lib/personal-mode';
import { accountLine } from '@/lib/personal-account/account';
import { useAccountStatus } from '@/components/personal-account/use-account-status';
import AccountSection from '@/components/personal-account/AccountSection';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const n = (v: number) => v.toLocaleString();

export const WIPE_WARNING = [
    "Clearing this browser's data deletes this key.",
    'Your past seals stay valid: their key is saved inside each project. A new key starts, and the record shows "new key added" from that day.',
    'Projects that are not in the cloud or exported are deleted too, with their record. Keep a cloud copy or export your project.',
];
export const WHAT_IS_RECORDED =
    'Every action that changes your work or asks the AI, with its time. Never your keystrokes, never your mouse. ' +
    'Your work stays in your project; only a fingerprint (a code that reveals nothing) leaves it.';

const row: React.CSSProperties = { display: 'grid', gridTemplateColumns: '160px 1fr', gap: 10, padding: '4px 0', fontSize: 12.5 };
const k: React.CSSProperties = { color: 'var(--stw-tx3)' };
const v: React.CSSProperties = { color: 'var(--stw-tx)', fontVariantNumeric: 'tabular-nums' };
const sealRow: React.CSSProperties = { display: 'grid', gridTemplateColumns: '160px 110px 1fr', gap: 10, padding: '4px 0', fontSize: 12.5, fontVariantNumeric: 'tabular-nums' };
const stamp = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const head: React.CSSProperties = { color: 'var(--stw-tx2)', fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', margin: '16px 0 4px' };
const para: React.CSSProperties = { color: 'var(--stw-tx2)', fontSize: 12.5, lineHeight: 1.5, margin: '4px 0' };

function Line({ label, children, testId }: { label: string; children: React.ReactNode; testId?: string }) {
    return <div style={row} data-testid={testId}><span style={k}>{label}</span><span style={v}>{children}</span></div>;
}

export default function AuthorshipTab() {
    const project = useProjectStore(s => s.project);
    const projectId = project?.id ?? null;
    const [st, setSt] = useState<AuthorshipStatus | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [checking, setChecking] = useState(false);
    const [checkedAt, setCheckedAt] = useState<Date | null>(null);
    const [allSeals, setAllSeals] = useState(false);
    const { user } = useAuth();
    const personal = isPersonalMode();
    // Personal copy: our server's witness + log come with the Story Town account; without it, the plain reason.
    const [acct, reloadAcct] = useAccountStatus();
    const noServer = personal && !acct?.connected ? (acct ? accountLine(acct) : 'Story Town account: checking…') : null;
    // Personal mode: no account — the credit is kept on this computer (credit.ts), read once here.
    const [personalCredit, setPersonalCredit] = useState<string | null>(null);
    useEffect(() => { if (personal) void currentCredit().then(setPersonalCredit); }, [personal]);
    const accountCredit = personal ? personalCredit : creditOf(user);
    const [credit, setCredit] = useState<string | null>(null);
    const [creditNote, setCreditNote] = useState<string | null>(null);
    const [making, setMaking] = useState(false);
    const [made, setMade] = useState<string | null>(null);
    const shownCredit = credit ?? accountCredit ?? '';

    const keepCredit = async () => {
        if (credit === null || credit.trim() === (accountCredit ?? '')) return;
        try {
            const saved = await saveCredit(credit);
            setCredit(saved);
            setCreditNote('Saved · new proofs will say this');
        } catch (err) {
            setCreditNote((err as Error).message);
            useErrorLogStore.getState().log("Your credit wasn't saved", (err as Error).message, 'Authorship', 'error');
        }
    };

    const makeProof = async () => {
        if (!projectId) return;
        const problem = creditProblem(shownCredit);
        if (problem) { setCreditNote(problem); return; }
        setMaking(true);
        setMade(null);
        try {
            const out = await makeProofForProject(projectId, project?.name || 'Untitled', shownCredit);
            setMade(`Downloaded ${out.name}`);
            await load(false);
        } catch (err) {
            const msg = (err as Error).message;
            setMade(`Not made: ${msg}`);
            useErrorLogStore.getState().log("The proof package wasn't made", msg, 'Authorship', 'error');
        } finally {
            setMaking(false);
        }
    };

    const load = useCallback(async (announce: boolean) => {
        try {
            const s = await currentAuthorshipStatus(projectId);
            setSt(s);
            setError(null);
            if (announce && s.project && !s.project.intact) {
                useErrorLogStore.getState().log("This project's authorship record failed its check", s.project.problem ?? undefined, 'Authorship', 'error');
            }
        } catch (err) {
            const msg = (err as Error).message;
            setError(msg);
            useErrorLogStore.getState().log("Your authorship record couldn't be read", msg, 'Authorship', 'error');
        }
    }, [projectId]);

    useEffect(() => { void load(false); }, [load]);

    const check = async () => {
        setChecking(true);
        await load(true);
        setCheckedAt(new Date());
        setChecking(false);
    };

    const p = st?.project ?? null;
    return (
        <div data-testid="authorship-settings">
            <div className="stw-ov">
                <span><span className="stw-dot" />Same for every plan · always on</span>
                {st?.key && <span>Key <strong>{st.key.short}</strong></span>}
                {p && <span>{project?.name || 'This project'} · {p.intact ? 'Intact' : 'Changed'}</span>}
            </div>
            {error && <p className="stw-err" role="alert">Couldn&apos;t read your authorship record: {error}</p>}

            <div style={head}>Your credit</div>
            <div style={row}>
                <span style={k}>Credit as</span>
                <span>
                    <input
                        className="stw-credit"
                        data-testid="auth-credit"
                        value={shownCredit}
                        maxLength={CREDIT_MAX}
                        placeholder="Your name, a studio or a handle"
                        onChange={e => { setCredit(e.target.value); setCreditNote(null); }}
                        onBlur={() => void keepCredit()}
                        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    />
                </span>
            </div>
            <p style={{ ...para, marginLeft: 170 }} data-testid="auth-credit-note">
                {creditNote ?? 'How your name appears on proofs and film pages: your name, a studio or a handle like @yourname. Each proof signs it as it is when you make it; proofs you already made keep their name.'}
            </p>

            {personal && (
                <>
                    <div style={head}>Story Town account</div>
                    <AccountSection st={acct} reload={reloadAcct} />
                </>
            )}

            <div style={head}>Your signing key</div>
            <Line label="This browser" testId="auth-key">{st?.key ? `key ${st.key.short}` : st ? 'made with your first decision' : '…'}</Line>
            <Line label="Made">{day(st?.key?.made ?? null)}</Line>
            <Line label="Seals signed">{st?.key ? `${n(st.key.sealsSigned)} · ${n(st.key.projects)} ${st.key.projects === 1 ? 'project' : 'projects'}` : '0'}</Line>
            <Line label="Waiting for the server">{noServer ?? (st ? (st.waiting ? `${n(st.waiting)} decisions · sent when you're online and signed in` : 'none') : '…')}</Line>
            <div style={{ margin: '8px 0 4px' }} data-testid="auth-wipe-warning">
                {WIPE_WARNING.map((t, i) => <p key={i} style={{ ...para, color: i === 0 ? 'var(--stw-tx)' : para.color }}>{t}</p>)}
            </div>

            <div style={head}>{project?.name || 'This project'}</div>
            {!projectId && <p style={para}>Open a project to see its record.</p>}
            {projectId && !p && st && <p style={para}>Nothing recorded yet. Your first change starts the record.</p>}
            {p && (
                <>
                    <Line label="Decisions" testId="auth-decisions">{n(p.decisions)} · {n(p.byYou)} by you · {n(p.byAd)} by your AD</Line>
                    <Line label="AI generations">{n(p.generations)}</Line>
                    <Line label="Takes rejected">{n(p.rejected)}</Line>
                    <Line label="Imported files">{n(p.imported)}</Line>
                    <Line label="Sealed sessions">{n(p.seals)}{p.unsealed ? ` · ${n(p.unsealed)} decisions not sealed yet` : ''}</Line>
                    <Line label="Devices">{n(p.devices)}</Line>
                    <Line label="Dates">{day(p.first)} to {day(p.last)}</Line>
                    <Line label="Record check" testId="auth-check-result">
                        <span style={{ color: p.intact ? 'var(--stw-ok)' : 'var(--stw-bad)' }}>{p.intact ? 'Intact' : p.problem}</span>
                        {checkedAt && <span style={k}> · checked {checkedAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>}
                    </Line>
                </>
            )}
            {p && p.sealList.length > 0 && (
                <div data-testid="auth-seals">
                    <div style={head}>{project?.name || 'This project'} · Seals</div>
                    {(allSeals ? p.sealList : p.sealList.slice(0, 8)).map(s => (
                        <div key={s.at} style={sealRow} data-testid="auth-seal-row">
                            <span style={k}>{stamp(s.at)}</span>
                            <span style={v}>{reasonWords(s.reason)}</span>
                            {s.block !== null ? (
                                <BitcoinHover sealed facts={<>{reasonWords(s.reason)} <span>{stamp(s.at)}</span> · in Bitcoin block <span>{s.block.toLocaleString()}</span></>}>
                                    <span style={{ color: 'var(--stw-gold)', cursor: 'default' }}>₿ Sealed in Bitcoin · block {s.block.toLocaleString()}</span>
                                </BitcoinHover>
                            ) : s.stamped ? (
                                <BitcoinHover sealed={false} facts={<>{reasonWords(s.reason)} <span>{stamp(s.at)}</span> · on its way into Bitcoin (usually a few hours)</>}>
                                    <span style={{ ...k, cursor: 'default' }}>Sealing in Bitcoin…</span>
                                </BitcoinHover>
                            ) : <span style={k}>Not sent to Bitcoin yet · sent when you&apos;re online</span>}
                        </div>
                    ))}
                    {p.sealList.length > 8 && (
                        <button type="button" className="stw-note" style={{ background: 'none', border: 0, padding: '4px 0', cursor: 'pointer' }} onClick={() => setAllSeals(!allSeals)}>
                            {allSeals ? 'Show fewer' : `${n(p.sealList.length - 8)} more`}
                        </button>
                    )}
                    <Line label="Witnessed by Story Town" testId="auth-witnessed">{noServer ?? `${n(p.witnessed)} of ${n(p.sealList.length)}`}</Line>
                    <Line label="In Bitcoin" testId="auth-in-bitcoin">{n(p.inBitcoin)} of {n(p.sealList.length)}</Line>
                </div>
            )}
            {projectId && (
                <div className="stw-line">
                    <button type="button" className="stw-btn" onClick={check} disabled={checking} data-testid="auth-check">
                        {checking ? 'Checking…' : 'Check record'}
                    </button>
                    <span className="stw-note">The same check anyone can run with the free open tool.</span>
                </div>
            )}
            {projectId && (
                <div className="stw-line">
                    <button type="button" className="stw-btn" onClick={makeProof} disabled={making} data-testid="auth-make-proof">
                        {making ? 'Making…' : 'Make proof package'}
                    </button>
                    <span className="stw-note" data-testid="auth-proof-result">
                        {made ?? 'Certificate (PDF), credit pictures and your sealed record, to hand to anyone. Signs your credit + this title.'}
                    </span>
                </div>
            )}

            <div style={head}>What is recorded</div>
            <p style={para}>{WHAT_IS_RECORDED}</p>

        </div>
    );
}

/* useAuthorshipCapture — writes the creator's authorship record from the live app (Write, Visualize, Bible).
   Mounted once in the pipeline layout. No UI. Spec: docs/design/authorship-ledger-v1.md; core: src/lib/authorship.
   - project / screenplay / AD-message changes → Capture (by id, grouped per 60 s pause) → the record keeper;
   - session end (30 min with no change, switching project, or the tab hidden 10 min) → one seal, max once a day;
   - opening a project checks its record; a failure goes to the Bell naming the decision. */

'use client';

import { useEffect } from 'react';
import { isOwnMuybridgeWrite, useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { getUserId } from '@/lib/user-storage';
import { configureKeepers, getKeeper, type BellKind } from '@/lib/authorship/app/keeper';
import { Capture } from '@/lib/authorship/app/capture';
import { currentActor, currentCause, lastAskSeq, onActorChange, setLastAsk } from '@/lib/authorship/app/actor';
import { isADWorking } from '@/lib/assistant-director/ad-recorder';
import type { Actor } from '@/lib/authorship/types';
import { sendOutbox } from '@/lib/authorship/app/sender';
import { addRecordToZip, importRecord, syncWithCloud } from '@/lib/authorship/app/record-files';
import { stampAndUpgrade } from '@/lib/authorship/app/bitcoin';
import { witnessSeals } from '@/lib/authorship/app/witness';
import { flashSealed, flashSealing, reasonWords, sealBlock } from '@/lib/authorship/app/flash';
import type { CloudDb, CloudRow, FileRecord, ZipLike } from '@/lib/authorship/app/record-files';
import { supabase } from '@/lib/supabase';
import { isPersonalMode } from '@/lib/personal-mode';
import { accountToken, hasAccount } from '@/lib/personal-account/account';

const SEND_MS = 5_000;
const CLOUD_MS = 60_000;
/** How often an open project's seals are stamped / checked for Bitcoin. */
const BITCOIN_MS = 10 * 60_000;

const bellLog = (kind: 'error' | 'warning', message: string, detail?: string) => useErrorLogStore.getState().log(message, detail, 'Authorship', kind);
const accountNow = () => { const u = getUserId(); return u && u !== 'anon' ? `sb:${u}` : null; };

/** False once the database says the `ots` column (migration 015) is missing; Bitcoin proofs then stay on this device + in files. */
let otsColumn = true;

/** authorship_chains via the user's own session (RLS: own rows only; the database only accepts growth). */
const cloudDb: CloudDb = {
    async pull(projectId) {
        let { data, error } = await supabase.from('authorship_chains')
            .select('chain,project_id,last_seq,lines,seals,key_records,ots').eq('project_id', projectId);
        if (error?.code === '42703') {
            // Migration 015 (Bitcoin receipts column) not run yet: read the rest, still loud elsewhere.
            ({ data, error } = await supabase.from('authorship_chains')
                .select('chain,project_id,last_seq,lines,seals,key_records').eq('project_id', projectId) as never);
            otsColumn = false;
        }
        if (error) return { error: error.message, missing: error.code === 'PGRST205' || error.code === '42P01' };
        return { rows: (data ?? []) as CloudRow[] };
    },
    async push(rows) {
        const body = otsColumn ? rows : rows.map(({ ots: _ots, ...r }) => r);
        const { error } = await supabase.from('authorship_chains').upsert(body, { onConflict: 'chain' });
        if (error) return { error: error.message, missing: error.code === 'PGRST205' || error.code === '42P01' };
        return { ok: true };
    },
};

/** Our server's log + witness: the SaaS session, or in the personal copy the Story Town account (the cloud record
 *  copy, cloudSync, stays OFF there — no cloud saving). */
const serverReachable = () => !isPersonalMode() || hasAccount();
const serverToken = async (): Promise<string | null> =>
    isPersonalMode() ? accountToken() : (await supabase.auth.getSession()).data.session?.access_token ?? null;

let syncing = false;
async function cloudSync(projectId: string | null | undefined, pull: boolean): Promise<void> {
    if (!projectId || syncing) return;
    if (isPersonalMode()) return; // personal mode: the record stays on this computer (+ files + Bitcoin), no cloud copy
    if (!(await supabase.auth.getSession()).data.session) return;
    syncing = true;
    try {
        await syncWithCloud(getKeeper(getUserId()), cloudDb, projectId, accountNow(), bellLog, { pull });
    } catch (err) {
        bellLog('error', "Your authorship record couldn't sync with the cloud", (err as Error).message);
    } finally {
        syncing = false;
    }
}

/** Seal receipts: Story Town's witness (after sending fingerprints, so the sealed decision is in the server log),
 *  then the Bitcoin stamp / check. Push to the cloud if anything changed. */
async function bitcoinPass(projectId: string | null | undefined): Promise<void> {
    if (!projectId) return;
    const bell = (kind: BellKind, message: string, detail?: string) => useErrorLogStore.getState().log(message, detail, 'Authorship', kind);
    // Personal copy: the witness + log are our LIVE server's, reached with the Story Town account (this copy's own
    // route forwards them). No account → none; the local record and the Bitcoin stamp still run.
    const w = !serverReachable() ? null : await sendNow().then(() => witnessSeals(getKeeper(getUserId()), projectId, {
        token: serverToken,
        fetch: (...a) => fetch(...a),
        bell,
    })).catch(err => { bell('error', "Story Town's witness couldn't co-sign your seals", (err as Error).message); return null; });
    const keeper = getKeeper(getUserId());
    const res = await stampAndUpgrade(keeper, projectId, {
        fetch: (url, init) => fetch(url, init as RequestInit),
        bell,
    });
    // The ₿ moment: grey when a seal sets off for Bitcoin, orange + one Bell line when Bitcoin confirms it.
    if (res.stamped || res.anchored.length) {
        const waiting = (await keeper.sealsNeedingBitcoin(projectId)).length;
        const name = useProjectStore.getState().project?.name || 'Your project';
        for (const s of res.anchored) {
            const when = new Date(s.statement.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
            const block = sealBlock(s);
            bell('success', 'Your work was sealed in Bitcoin ₿', `${name} · ${reasonWords(s.statement.reason).toLowerCase()} ${when}${block ? ` · Bitcoin block ${block.toLocaleString()}` : ''}`);
        }
        const last = res.anchored.at(-1);
        if (last) flashSealed(projectId, last, waiting);
        else {
            const newest = (await keeper.sealsNeedingBitcoin(projectId)).at(-1);
            if (newest) flashSealing(projectId, newest, waiting);
        }
    }
    if (w?.witnessed || res.stamped || res.anchored.length) void cloudSync(projectId, false);
}

/** Export: record + seal (+ Bitcoin stamp), then write authorship/ into the .storytown zip (called by saveStorytownProject). */
export async function addAuthorshipToExport(zip: unknown, projectId: string | null | undefined, projectJson: string): Promise<boolean> {
    const ok = await addRecordToZip(zip as ZipLike, getKeeper(getUserId()), projectId, projectJson, bellLog,
        () => authorshipCapture().flush(true), () => bitcoinPass(projectId));
    if (ok && projectId) void cloudSync(projectId, false);
    return ok;
}

/** The maker's official model name for the certificate (manifests → model labels → image catalog → the raw id). */
async function modelNamer(): Promise<(p: { name: string; model: string }) => string> {
    const [{ getProviderById }, { MODEL_LABELS }, { PROVIDER_CATALOG }] = await Promise.all([
        import('@/lib/studio-bridge/registry'), import('@/lib/llm/model-tiers'), import('@/lib/providers'),
    ]);
    return ({ name, model }) => {
        const m = getProviderById(name);
        const byId = m?.models.find(x => x.id === model);
        if (byId) return byId.name;
        if (m && m.models.length === 1) return m.models[0].name;
        if (Object.prototype.hasOwnProperty.call(MODEL_LABELS, model)) return MODEL_LABELS[model];
        for (const p of PROVIDER_CATALOG) { const hit = p.models.find(x => x.id === model); if (hit) return hit.name; }
        return m ? m.name.replace(/\s·.*$/, '') : model;
    };
}

/** Proof package for a project (Settings → Authorship button and the AD tool: one action, two doors). Signs the
 *  creator's credit + the title, witnesses + stamps the new seal, downloads the package. Throws the real reason. */
export async function makeProofForProject(projectId: string, title: string, credit?: string | null): Promise<{ name: string; facts: import('@/lib/authorship/app/proof').CertificateFacts }> {
    const [{ makeProofPackage }, { drawProofParts }, { currentCredit }, { checkBlocks }, { downloadBlob }] = await Promise.all([
        import('@/lib/authorship/app/proof'), import('@/lib/authorship/app/proof-art'), import('@/lib/authorship/app/credit'),
        import('@/lib/authorship/ots/headers'), import('@/lib/finish/ffmpeg-export'),
    ]);
    const who = credit?.trim() || (await currentCredit());
    if (!who) throw new Error('Set your credit first (Settings → Authorship → Credit as)');
    authorshipCapture().flush(true);
    const out = await makeProofPackage({
        keeper: getKeeper(getUserId()), projectId, title, credit: who, nameOf: await modelNamer(), art: drawProofParts,
        afterSeal: () => bitcoinPass(projectId),
        blocks: claims => checkBlocks(claims, ['https://mempool.space/api', 'https://blockstream.info/api'], (u: string) => fetch(u)),
    });
    downloadBlob(out.blob, out.name);
    void cloudSync(projectId, false);
    return { name: out.name, facts: out.facts };
}

/** Import: join the file's record to the open project's record once the project is in place (callers hydrate it). */
/** Import: called by each Open/Import button AFTER it has put the file's work into a project, so the record joins
 *  the project the work landed in. Checked first; a changed record is refused loudly (Bell names the decision). */
export function joinAuthorshipRecord(loaded: { authorship?: { record: FileRecord; fileName: string } | null }): void {
    const a = loaded.authorship;
    if (!a) return;
    void (async () => {
        try {
            const started = Date.now();
            let pid = useProjectStore.getState().project?.id;
            while (!pid && Date.now() - started < 15_000) {
                await new Promise(r => setTimeout(r, 250));
                pid = useProjectStore.getState().project?.id;
            }
            if (!pid) {
                bellLog('error', `The authorship record in ${a.fileName} wasn't added`, 'No project was open to add it to.');
                return;
            }
            const m = await importRecord(getKeeper(getUserId()), pid, a.record, a.fileName);
            if (m?.ok) void cloudSync(pid, false);
        } catch (err) {
            bellLog('error', `The authorship record in ${a.fileName} couldn't be added`, (err as Error).message);
        }
    })();
}
let sending = false;
/** Fingerprints → the server log (server time). Never content. One send at a time per tab. */
async function sendNow(): Promise<void> {
    if (sending || !serverReachable()) return;
    sending = true;
    try {
        await sendOutbox({
            keeper: getKeeper(getUserId()),
            token: serverToken,
            fetch: (...a) => fetch(...a),
            bell: (kind, message, detail) => useErrorLogStore.getState().log(message, detail, 'Authorship', kind),
        });
    } catch (err) {
        useErrorLogStore.getState().log("Your authorship record couldn't reach the server log", (err as Error).message, 'Authorship', 'error');
    } finally {
        sending = false;
    }
}

/** The AD's tool runner already says when it is working (beginADWork/endADWork): read it, change nothing there. */
const actorNow = (): Actor => (isADWorking() ? 'ad' : currentActor());

const DIFF_DELAY_MS = 800;
const TICK_MS = 15_000;
const IDLE_SEAL_MS = 30 * 60_000;
const HIDDEN_SEAL_MS = 10 * 60_000;

let capture: Capture | null = null;

/** The tab's capture (exported for the AI-result tap and export: flush before sealing). */
export function authorshipCapture(): Capture {
    if (!capture) {
        configureKeepers({ bell: (kind, message, detail) => useErrorLogStore.getState().log(message, detail, 'Authorship', kind) });
        capture = new Capture({
            record: (pid, input) => getKeeper(getUserId()).record(pid, input),
            actor: actorNow,
            cause: (pid) => currentCause() ?? (actorNow() === 'ad' ? lastAskSeq(pid) : null),
        });
    }
    return capture;
}

function sealSession(projectId: string | null | undefined): void {
    if (!projectId) return;
    authorshipCapture().flush(true);
    // Errors already go to the Bell inside seal(); nothing to add here.
    getKeeper(getUserId()).seal(projectId, 'session_end')
        .then(s => { if (s) void bitcoinPass(projectId); })
        .catch(() => undefined);
}

async function checkOnOpen(projectId: string): Promise<void> {
    await cloudSync(projectId, true);
    void bitcoinPass(projectId);
    const report = await getKeeper(getUserId()).check(projectId).catch((err: Error) => {
        useErrorLogStore.getState().log("This project's authorship record couldn't be read", err.message, 'Authorship', 'error');
        return null;
    });
    if (report && !report.ok && report.totals.chains > 0) {
        const e = report.errors[0];
        useErrorLogStore.getState().log(
            "This project's authorship record failed its check",
            `${e.message} (${e.code}, ${e.file}${e.line ? `:${e.line}` : ''}). Nothing was changed.`,
            'Authorship', 'error',
        );
    }
}

export function useAuthorshipCapture(): void {
    useEffect(() => {
        const cap = authorshipCapture();
        let diffTimer: ReturnType<typeof setTimeout> | null = null;
        let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
        let lastChange = Date.now();
        let openProject: string | null = useProjectStore.getState().project?.id ?? null;

        const runDiff = () => {
            diffTimer = null;
            const { project } = useProjectStore.getState();
            if (!project) return;
            if (project.id !== openProject) {
                const previous = openProject;
                openProject = project.id;
                sealSession(previous);
                void checkOnOpen(project.id);
            }
            cap.projectChanged(project as never);
            // Muybridge saves don't move updatedAt (projectChanged would skip them): its own diff + load rule.
            cap.muybridgeChanged(project.id, project.muybridgeCut as never, isOwnMuybridgeWrite(project.muybridgeCut));
            cap.scriptChanged(project.id, useScreenplayStore.getState().document as never);
        };
        let lastActor: Actor = actorNow();
        const schedule = () => {
            lastChange = Date.now();
            const a = actorNow();
            // While the AD works (or the moment the actor changes) compare at once, so each change gets the right name.
            if (a === 'ad' || a !== lastActor) {
                lastActor = a;
                if (diffTimer) { clearTimeout(diffTimer); diffTimer = null; }
                runDiff();
                return;
            }
            if (!diffTimer) diffTimer = setTimeout(runDiff, DIFF_DELAY_MS);
        };

        // Baseline now (opening the app is not a decision), then listen.
        runDiff();
        if (openProject) void checkOnOpen(openProject);
        const unsubProject = useProjectStore.subscribe(schedule);
        const unsubScript = useScreenplayStore.subscribe(schedule);
        // The AD starting/stopping a tool: write what's pending under the right actor first.
        const unsubActor = onActorChange(() => {
            if (diffTimer) { clearTimeout(diffTimer); diffTimer = null; }
            runDiff();
            cap.flush(true);
        });
        const unsubAd = useADConversationStore.subscribe((s, prev) => {
            if (!s.activeProjectId || s.activeProjectId !== prev.activeProjectId || s.turns.length <= prev.turns.length) return;
            const pid = s.activeProjectId;
            for (const t of s.turns.slice(prev.turns.length)) {
                if (t.role !== 'user' || t.hidden || !t.content) continue;
                void cap.askedAd(pid, t.content).then(seq => { if (seq !== null) setLastAsk(seq, pid); });
            }
        });

        const sendTimer = setInterval(() => { void sendNow(); }, SEND_MS);
        const cloudTimer = setInterval(() => { void cloudSync(openProject, false); }, CLOUD_MS);
        const bitcoinTimer = setInterval(() => { void bitcoinPass(openProject); }, BITCOIN_MS);
        const tick = setInterval(() => {
            cap.flush();
            if (openProject && Date.now() - lastChange >= IDLE_SEAL_MS) {
                lastChange = Date.now();
                sealSession(openProject);
            }
        }, TICK_MS);
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') {
                cap.flush(true);
                hiddenTimer = setTimeout(() => sealSession(openProject), HIDDEN_SEAL_MS);
            } else if (hiddenTimer) {
                clearTimeout(hiddenTimer);
                hiddenTimer = null;
            }
        };
        const onPageHide = () => cap.flush(true);
        const onAiResult = (ev: Event) => {
            const u = (ev as CustomEvent<{ projectId?: string; channel?: string; provider?: string; model?: string; generationId?: string }>).detail;
            const pid = u?.projectId || useProjectStore.getState().project?.id;
            if (pid && u?.provider && u.provider !== 'unknown') cap.aiReceived(pid, u);
        };
        const onMuybridgeOpened = (ev: Event) => {
            const d = (ev as CustomEvent<{ projectId?: string; cut?: unknown; segments?: unknown[] }>).detail;
            if (d?.projectId) cap.muybridgeOpened(d.projectId, d, useProjectStore.getState().project?.muybridgeCut);
        };
        window.addEventListener('st:muybridge-opened', onMuybridgeOpened);
        window.addEventListener('st:ai-result', onAiResult);
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('pagehide', onPageHide);

        return () => {
            unsubProject(); unsubScript(); unsubActor(); unsubAd();
            clearInterval(tick);
            clearInterval(sendTimer);
            clearInterval(cloudTimer);
            clearInterval(bitcoinTimer);
            if (diffTimer) clearTimeout(diffTimer);
            if (hiddenTimer) clearTimeout(hiddenTimer);
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', onPageHide);
            window.removeEventListener('st:ai-result', onAiResult);
            window.removeEventListener('st:muybridge-opened', onMuybridgeOpened);
            cap.flush(true);
        };
    }, []);
}

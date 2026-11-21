'use client';

/* The drop zone + result. Reads ONLY the authorship/ part of the file, runs the same verifyRecord as the open checker,
   then asks two public block sources (from this browser) whether Bitcoin really holds the proof's blocks. */

import { useCallback, useRef, useState } from 'react';
import type { Verdict } from '@/lib/authorship/words';

const SOURCES = [
    { url: 'https://mempool.space/api', name: 'mempool.space' },
    { url: 'https://blockstream.info/api', name: 'blockstream.info' },
];

type State = { step: 'idle' } | { step: 'reading'; name: string } | { step: 'done'; name: string; v: Verdict } | { step: 'error'; name: string; message: string };

export async function checkFile(file: Blob, fetcher: (u: string) => Promise<Response> = u => fetch(u)): Promise<Verdict> {
    const [{ default: JSZip }, { readRecordFromZip }, { verifyRecord }, { checkBlocks }, { verdictWords }] = await Promise.all([
        import('jszip'), import('@/lib/authorship/app/record-files'), import('@/lib/authorship/verify'),
        import('@/lib/authorship/ots/headers'), import('@/lib/authorship/words'),
    ]);
    let zip;
    try { zip = await JSZip.loadAsync(await file.arrayBuffer()); } catch { throw new Error("This isn't a proof package or a .storytown file (it couldn't be opened as one)"); }
    const rec = await readRecordFromZip(zip);
    if (!rec || !Object.keys(rec.files).some(p => p.startsWith('chains/'))) throw new Error('This file has no authorship record in it');
    const report = verifyRecord(rec.files);
    let blocks = null;
    if (report.ok && report.bitcoin.length) {
        try { blocks = await checkBlocks(report.bitcoin, SOURCES.map(s => s.url), fetcher); } catch { blocks = null; }
    }
    return verdictWords(report, blocks, SOURCES.map(s => s.name));
}

export default function VerifyDrop() {
    const [state, setState] = useState<State>({ step: 'idle' });
    const [over, setOver] = useState(false);
    const input = useRef<HTMLInputElement>(null);

    const run = useCallback(async (file: File | undefined) => {
        if (!file) return;
        setState({ step: 'reading', name: file.name });
        try {
            setState({ step: 'done', name: file.name, v: await checkFile(file) });
        } catch (err) {
            setState({ step: 'error', name: file.name, message: (err as Error).message });
        }
    }, []);

    return (
        <div className="verify-box">
            <button
                type="button"
                className={`verify-drop${over ? ' is-over' : ''}`}
                data-testid="verify-drop"
                onClick={() => input.current?.click()}
                onDragOver={e => { e.preventDefault(); setOver(true); }}
                onDragLeave={() => setOver(false)}
                onDrop={e => { e.preventDefault(); setOver(false); void run(e.dataTransfer.files[0]); }}
            >
                {state.step === 'reading' ? `Checking ${state.name}…` : 'Drop a proof here, or click to choose a file'}
                <span>Nothing leaves your computer</span>
            </button>
            <input ref={input} type="file" accept=".zip,.storytown" hidden data-testid="verify-input" onChange={e => void run(e.target.files?.[0])} />

            {state.step === 'error' && (
                <div className="verify-result" role="alert" data-testid="verify-result">
                    <p className="verify-headline is-fail">✕ {state.name} couldn&apos;t be checked</p>
                    <p className="verify-line">{state.message}</p>
                </div>
            )}
            {state.step === 'done' && (
                <div className="verify-result" data-testid="verify-result" data-ok={state.v.ok}>
                    <p className={`verify-headline ${state.v.ok ? 'is-ok' : 'is-fail'}`}>{state.v.ok ? '✓' : '✕'} {state.v.headline}</p>
                    <ul className="verify-lines">
                        {state.v.lines.map(l => (
                            <li key={l.text} className={`verify-line is-${l.mark}`}>
                                <span className="verify-mark">{l.mark === 'ok' ? '✓' : l.mark === 'fail' ? '✕' : l.mark === 'btc' ? '₿' : '·'}</span>
                                {l.text}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}

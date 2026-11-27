'use client';

/* S24 (owner 2026-11-16): a character is a FACE AND A VOICE. The Voice line on the Story Bible character card:
   pick a house voice (▶ = its free sample) → Preview (PAID: the voice says one of the character's own lines; the real
   price is in the confirm before anything is made — never on the card, NO-PRICES lock; the sample is kept as a take)
   → Keep (saved on the card by id).
   A voice-only character (narrator, a phone voice, V.O.) gets one too. Calls lib/line-reads-run — the AD's door too. */
import React, { useEffect, useState } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { StSelect } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { askConfirm } from '@/components/ui/confirm-host';
import { appToast } from '@/hooks/use-app-toast';
import { ELEVEN_VOICES, VOICE_ACCENT } from '@/lib/house-voices';
import { previewWords } from '@/lib/line-reads';
import { pickCharacterVoice, previewVoice, quoteSpeech } from '@/lib/line-reads-run';
import { PlaySound } from '@/components/shared/PlaySound';

export function CharacterVoiceLine({ entityId }: { entityId: string }) {
    const e = useProjectStore((s) => s.project?.bibleEntities.find((x) => x.id === entityId));
    const scenes = useProjectStore((s) => s.project?.scenes);
    const kept = e?.voice?.id || '';
    const [cand, setCand] = useState(kept);
    const [busy, setBusy] = useState(false);
    /** Why Preview can't run (no fal key…) — the grid's own words; the price itself is said only in the confirm. */
    const [off, setOff] = useState<string | null>(null);
    useEffect(() => { setCand(kept); }, [kept]);
    const words = e && scenes ? previewWords({ scenes, bibleEntities: [e] }, entityId).words : '';
    useEffect(() => {
        let live = true;
        if (!words) return;
        quoteSpeech(words)
            .then(() => { if (live) setOff(null); })
            .catch((err) => { if (live) setOff(err instanceof Error ? err.message : String(err)); });
        return () => { live = false; };
    }, [words]);
    if (!e || e.type !== 'character') return null;

    const keep = (v: string) => {
        try { pickCharacterVoice(entityId, v); appToast.success(`${e.name}'s voice: ${v}.`); }
        catch (err) { appToast.error('The voice was not kept.', err instanceof Error ? err.message : String(err), 'Story Bible'); }
    };
    const preview = async () => {
        setBusy(true);
        try { await previewVoice(entityId, cand, askConfirm); }
        catch { /* previewVoice already put the plain error in the Bell */ }
        finally { setBusy(false); }
    };
    const previews = e.voice?.previews ?? [];

    return (
        <div className="bdp-field" data-character-voice={entityId}>
            <span className="bdp-label">Voice</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                <StSelect value={cand} onChange={(ev) => setCand(ev.target.value)} aria-label={`${e.name}'s voice`} style={{ flex: '1 1 140px', minWidth: 0 }}>
                    <option value="">{kept ? '—' : 'No voice yet'}</option>
                    {ELEVEN_VOICES.map((v) => <option key={v} value={v}>{v} — {VOICE_ACCENT[v]}</option>)}
                </StSelect>
                {cand && <PlaySound src={`/voice-samples/eleven/${cand}.mp3`} title={`Hear ${cand} (free sample)`} />}
                <Button variant="outline" size="sm" disabled={!cand || busy || !!off} data-voice-preview=""
                    title={off ?? (cand ? `${cand} says: "${words}" — paid (the price is asked first), kept as a take on the card` : 'Pick a voice first')}
                    onClick={() => { void preview(); }}>
                    {busy ? 'Making…' : 'Preview'}
                </Button>
                {cand && cand !== kept && <Button variant="outline" size="sm" data-voice-keep="" onClick={() => keep(cand)}>Keep</Button>}
            </div>
            {off && <div style={{ fontSize: 11, color: 'var(--destructive, #dc2626)' }}>{off}</div>}
            {previews.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 2 }} data-voice-previews="">
                    {[...previews].reverse().map((t) => (
                        <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                            <PlaySound mediaKey={t.mediaKey} title={`${t.voiceId}: "${t.words}"`} />
                            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={t.words}>
                                {t.voiceId}{t.voiceId === kept ? ' (kept)' : ''} · &ldquo;{t.words}&rdquo;
                            </span>
                            {t.voiceId !== kept && <Button variant="text" size="text" className="text-xs underline" onClick={() => keep(t.voiceId)}>Keep</Button>}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

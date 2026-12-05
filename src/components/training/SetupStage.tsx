'use client';
/** Setup: add clips (many files / whole folders), review captions, settings, "Ready to train?". */
import { clipPreviewUrl } from '@/lib/training/training-storage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { clipFile, podConnected, useTrainingStore, type StudioClip } from '@/stores/training-store';
import { checksOf, clipFlag, isReady, notReadyReason, readiness } from '@/lib/training/training-readiness';
import { bucketsOf } from '@/lib/training/training-choices';
import { openTrainKindMenu } from '@/components/bible/TrainKindHost';
import { appToast } from '@/hooks/use-app-toast';
import { askConfirm, askText } from '@/components/ui/confirm-host';
import { captionSummaryLine, needsCaption } from '@/lib/training/training-captions';
import { Label } from './Help';
import { AdvancedSettings } from './AdvancedSettings';
import { withHours } from './TrainingStage';
import { TrainingGpu } from './TrainingGpu';
import { useCloudGpuStore } from '@/lib/cloud-gpu/cloud-gpu';
import { LoadingLine } from '@/components/ui/loading-line';

type Filter = 'all' | 'review' | 'flagged' | 'approved';
const VIDEO = /\.(mp4|mov|webm|mkv|mxf)$/i;

/** Files from a drop, including whole folders (folder name = the scene group). */
async function filesFromDrop(dt: DataTransfer): Promise<{ file: File; scene: string }[]> {
  const out: { file: File; scene: string }[] = [];
  const walk = async (entry: FileSystemEntry, scene: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      if (VIDEO.test(file.name)) out.push({ file, scene });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) { // readEntries returns batches until empty
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, entry.name);
      }
    }
  };
  const entries = Array.from(dt.items).map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  if (entries.length) for (const e of entries) await walk(e, 'Unsorted');
  else for (const f of Array.from(dt.files)) if (VIDEO.test(f.name)) out.push({ file: f, scene: 'Unsorted' });
  return out;
}
const fromInput = (list: FileList | null) =>
  Array.from(list ?? []).filter((f) => VIDEO.test(f.name)).map((file) => {
    const parts = (file.webkitRelativePath || '').split('/');
    return { file, scene: parts.length > 1 ? parts[parts.length - 2] : 'Unsorted' };
  });

const loud = (e: unknown) => appToast.error((e as Error).message);
const mb = (n: number) => `${(n / 1024 ** 2).toFixed(0)} MB`;

/** `kindWords` = what this LoRA learns, already picked in "What do you want to train?" (the page header's words). */
export function SetupStage({ onStarted, kindWords }: { onStarted: () => void; kindWords: string }) {
  const st = useTrainingStore();
  const [over, setOver] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [reviewAt, setReviewAt] = useState<number | null>(null);
  const [find, setFind] = useState({ open: false, a: '', b: '' });
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  const add = (picked: { file: File; scene: string }[]) => {
    if (!picked.length) return appToast.error('No video files there (MP4, MOV, WEBM, MKV)');
    st.addFiles(picked).catch(loud);
  };
  const checks = checksOf(st.choices, st.target?.person); // Subject + "This is a real person" / "Include their voice?"
  const actor = !!checks.person;
  const lengths = bucketsOf(st.choices).map((b) => b[2]);
  const flagOf = (c: StudioClip) => clipFlag(c, checks, lengths); // the AD reads the same (training-report)
  const shown = st.clips.filter((c) => filter === 'all' ? true : filter === 'review' ? !c.reviewed && !c.leftOut
    : filter === 'flagged' ? !!flagOf(c) || c.leftOut : c.reviewed);
  const scenes = useMemo(() => [...new Set(shown.map((c) => c.scene))], [shown]);
  const uploading = st.clips.filter((c) => !c.uploaded && !c.uploadError);
  useCloudGpuStore((s) => `${s.training?.phase}|${s.rental?.phase}`); // re-read "GPU ready" when a GPU's phase moves
  const lines = readiness(st.clips, { ...checks, consent: st.consent, podReady: podConnected(), lengths });
  const ready = isReady(lines);
  const counts = { all: st.clips.length, review: st.clips.filter((c) => !c.reviewed && !c.leftOut).length,
    flagged: st.clips.filter((c) => !!flagOf(c) || c.leftOut).length, approved: st.clips.filter((c) => c.reviewed).length };
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // Review mode keys: Space play · Enter approve + next · ←/→ · X leave out
  // The first AI captions open HERE, each next to its playing clip (owner 2026-11-20) — Review mode, reused, on just those.
  const pv = st.previewing;
  const reviewList = pv ? pv.ids.map((id) => st.clips.find((c) => c.id === id)).filter((c): c is StudioClip => !!c)
    : st.clips.filter((c) => !c.leftOut);
  useEffect(() => {
    if (!pv) { setReviewAt(null); return; }
    setReviewAt(0);
    requestAnimationFrame(() => document.querySelector('[data-testid=trs-review]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [pv]);
  // All first clips discarded: nothing left to check — close the question (Caption all starts fresh next time).
  useEffect(() => { if (pv && !reviewList.length) st.answerPreview(false); }, [pv, reviewList.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = reviewAt !== null ? Math.min(reviewAt, reviewList.length - 1) : null;
  const current = at !== null ? reviewList[at] : undefined;
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'TEXTAREA' && e.key !== 'Enter') return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); st.approve([current.id]); setReviewAt((i) => Math.min((i ?? 0) + 1, reviewList.length - 1)); }
      else if (e.key === 'ArrowRight') setReviewAt((i) => Math.min((i ?? 0) + 1, reviewList.length - 1));
      else if (e.key === 'ArrowLeft') setReviewAt((i) => Math.max((i ?? 0) - 1, 0));
      else if (e.key.toLowerCase() === 'x') st.updateClip(current.id, { leftOut: true });
      else if (e.key === ' ') { e.preventDefault(); const v = videoRef.current; if (v) v.paused ? void v.play() : v.pause(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, reviewList.length, st]);

  const train = async () => {
    try {
      if (await withHours(() => st.start())) onStarted(); // the hours check: "Add N hours" when the run won't fit
    } catch (e) { loud(e); }
  };
  const captionAll = async () => {
    try {
      const s = await st.captionAll();
      (s.failed || s.stopped ? appToast.error : appToast.success)(captionSummaryLine(s));
    } catch (e) { loud(e); }
  };
  const toCaption = st.clips.filter(needsCaption).length;
  const addDirection = async (scene: string) => {
    const d = await askText({ title: `Direction for ${scene}`, message: 'Added to every caption in this scene.',
      placeholder: 'e.g. trying not to let him see how much it hurts', okLabel: 'Add direction' });
    if (!d) return;
    for (const c of st.clips.filter((x) => x.scene === scene))
      st.updateClip(c.id, { caption: `${c.caption.replace(/\s*Direction:[\s\S]*$/, '')}${c.caption ? ' ' : ''}Direction: ${d.trim()}`, reviewed: false });
  };
  const replaceAll = () => {
    if (!find.a) return;
    let n = 0;
    for (const c of st.clips) if (c.caption.includes(find.a)) { n++; st.updateClip(c.id, { caption: c.caption.split(find.a).join(find.b), reviewed: false }); }
    appToast.success(`Changed ${n} caption${n === 1 ? '' : 's'} — they need a look again`);
    setFind({ open: false, a: '', b: '' });
  };

  return (
    // three columns (owner 2026-11-20): upload · clips and captions · settings + Train — each scrolls on its own
    <div className="trs-3col">
      <section aria-label="Add clips" className="trs-panel trs-col">
        <div className={`trs-drop ${over ? 'trs-drop--over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={async (e) => { e.preventDefault(); setOver(false); add(await filesFromDrop(e.dataTransfer)); }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Drop clips or whole folders here</div>
          <div className="trs-hint">MP4, MOV (ProRes too), WEBM, MKV · any number of files · a folder&apos;s name becomes its scene</div>
          <div className="trs-row" style={{ justifyContent: 'center' }}>
            <button className="trs-btn" onClick={() => filesRef.current?.click()}>Choose files…</button>
            <button className="trs-btn" onClick={() => folderRef.current?.click()}>Choose a folder…</button>
          </div>
          <input ref={filesRef} type="file" multiple accept="video/*,.mov,.mkv,.mxf" hidden onChange={(e) => { add(fromInput(e.target.files)); e.target.value = ''; }} />
          {/* @ts-expect-error webkitdirectory is a real, non-standard input attribute */}
          <input ref={folderRef} type="file" webkitdirectory="" multiple hidden onChange={(e) => { add(fromInput(e.target.files)); e.target.value = ''; }} />
          <div className="trs-hint">MXF straight from the camera is not accepted by the GPU yet — export the takes as MOV or MP4.</div>
        </div>
        <div className="trs-col" style={{ minWidth: 0 }}>
          <h2 className="trs-h">{uploading.length ? `Uploading · ${uploading.length} left` : `${st.clips.filter((c) => c.uploaded).length} clips in your storage`}</h2>
          {st.clips.filter((c) => !c.uploaded || c.uploadError).slice(0, 8).map((c) => (
            <div key={c.id} className="trs-rail trs-col" style={{ gap: 4 }}>
              <div className="trs-row" style={{ justifyContent: 'space-between' }}>
                <span className="trs-mono" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</span>
                <span className={c.uploadError ? 'trs-err' : 'trs-hint'} style={{ fontSize: 11 }}>
                  {c.uploadError ?? (c.progress ? `${Math.round((100 * c.progress.sent) / c.progress.total)}% · ${mb(c.progress.sent)} of ${mb(c.progress.total)}` : 'waiting')}
                </span>
              </div>
              {!c.uploadError && <div className="trs-bar"><div style={{ width: `${c.progress ? (100 * c.progress.sent) / c.progress.total : 0}%` }} /></div>}
            </div>
          ))}
          <div className="trs-hint">Clips go to your own private Storytown storage. Keep this tab open until uploads finish.</div>
        </div>
      </section>

        <section className="trs-panel trs-main">
          <div className="trs-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <h2 className="trs-h">Clips and captions · by scene</h2>
            <div className="trs-row">
              {st.captioning
                ? <><span className="trs-hint" role="status">Captioning {st.captioning.at} of {st.captioning.total}{st.captioning.failed ? ` · ${st.captioning.failed} failed` : ''}</span>
                  <button className="trs-btn" onClick={st.stopCaptioning}>Stop</button></>
                : <button className="trs-btn trs-btn--hi" disabled={!toCaption} onClick={captionAll}
                  title={toCaption ? `Gemini watches each clip with its sound and drafts its caption with Lightricks' own instruction (${toCaption} without words; your own captions are never touched). The first three come to you to read before the rest. You approve each one.` : 'Every clip in training already has words'}>Caption all (AI) — Lightricks' captioner (Gemini 3.6 Flash)</button>}
              <button className="trs-btn" disabled={!reviewList.length} onClick={() => setReviewAt(reviewAt === null ? 0 : null)}>{reviewAt === null ? 'Review mode' : 'Close review'}</button>
            </div>
          </div>
          <div className="trs-rail trs-row" style={{ marginBottom: 12 }}>
            {(['all', 'review', 'flagged', 'approved'] as Filter[]).map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className={`trs-btn trs-btn--sm ${filter === f ? 'trs-btn--hi' : ''}`}>
                {{ all: 'All', review: 'Needs review', flagged: 'Flagged', approved: 'Approved' }[f]} · {counts[f]}
              </button>
            ))}
            <span className="trs-hint">{sel.size} selected</span>
            <button className="trs-btn trs-btn--sm" disabled={!sel.size} onClick={() => { st.approve([...sel]); setSel(new Set()); }}>Approve selected</button>
            <button className="trs-btn trs-btn--sm" disabled={!sel.size} onClick={() => { for (const id of sel) st.updateClip(id, { leftOut: true }); setSel(new Set()); }}>Leave out of training</button>
            <button className="trs-btn trs-btn--sm" data-testid="trs-delete-selected" disabled={!sel.size} onClick={async () => {
              if (!(await askConfirm({ title: `Delete ${sel.size} clip${sel.size === 1 ? '' : 's'}?`, message: 'They are removed from this LoRA and from your storage for good. To keep them but not train on them, use Leave out instead.', okLabel: 'Delete', danger: true }))) return;
              try { const n = await st.removeClips([...sel]); setSel(new Set()); appToast.success(`Deleted ${n} clip${n === 1 ? '' : 's'}`); } catch (e) { loud(e); }
            }}>Delete</button>
            <button className="trs-btn trs-btn--sm" onClick={() => setFind((f) => ({ ...f, open: !f.open }))}>Find &amp; replace</button>
          </div>
          {find.open && (
            <div className="trs-row trs-rail" style={{ marginBottom: 12 }}>
              <input className="trs-input" placeholder="Find" value={find.a} onChange={(e) => setFind({ ...find, a: e.target.value })} />
              <input className="trs-input" placeholder="Replace with" value={find.b} onChange={(e) => setFind({ ...find, b: e.target.value })} />
              <button className="trs-btn" onClick={replaceAll}>Replace in every caption</button>
            </div>
          )}

          {current && (
            <div data-testid="trs-review" className="trs-col" style={{ gap: 10, padding: 14, marginBottom: 16, borderRadius: 8, border: '1px solid var(--trs-blue)', background: 'var(--trs-panel2)' }}>
              {/* Polish (owner 2026-11-20: "that empty space, arrange it different"): the heading across the top; the LEFT
                  column = the clip + what to do with it (which clip, jump between them, keys, the answer); the RIGHT = the words. */}
              {pv && <div className="trs-row" style={{ justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 6 }}>
                <strong style={{ fontSize: 14 }}>The first AI captions — check each one against its clip</strong>
                <span className="trs-hint">Play it, read the words, fix anything wrong.</span>
              </div>}
              <div className="trs-split" style={{ alignItems: 'stretch', gap: 14 }}>
                <div className="trs-col" style={{ flex: '1 1 360px', minWidth: 0, gap: 10 }}>
                  <div className="trs-thumb"><Preview id={current.id} path={current.storagePath} vref={videoRef} big /></div>
                  <div className="trs-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <span className="trs-mono trs-hint">{current.name}</span>
                    <span className="trs-row" style={{ gap: 4 }}>
                      {reviewList.length <= 12 && reviewList.map((c, i) => (
                        <button key={c.id} className={`trs-btn trs-btn--sm${i === at ? ' trs-btn--hi' : ''}`} aria-label={`Clip ${i + 1}`}
                          onClick={() => setReviewAt(i)}>{c.reviewed ? '✓ ' : ''}{i + 1}</button>))}
                      {reviewList.length > 12 && <span className="trs-hint">{(at ?? 0) + 1} of {reviewList.length}</span>}
                    </span>
                  </div>
                  <div className="trs-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {current.reviewed
                      ? <span className="trs-hint">✓ Approved</span>
                      : <button className="trs-btn trs-btn--sm" onClick={() => st.approve([current.id])}>Approve</button>}
                    <button className="trs-btn trs-btn--sm" data-testid="trs-review-leaveout" onClick={() => st.updateClip(current.id, { leftOut: !current.leftOut })}>
                      {current.leftOut ? 'Put back in training' : "Leave out — don't train on this clip"}</button>
                    {current.leftOut && <span className="trs-hint" style={{ color: 'var(--trs-warn, #f59e0b)' }}>Left out</span>}
                    <button className="trs-btn trs-btn--sm" data-testid="trs-review-delete" style={{ marginLeft: 'auto' }} onClick={async () => {
                      // "Discard clip right there" (owner 2026-11-20) — the same Delete as the toolbar: list AND storage, app confirm, loud.
                      if (!(await askConfirm({ title: `Discard ${current.name}?`, message: 'It is deleted from this LoRA and from your storage for good.', okLabel: 'Discard', danger: true }))) return;
                      try { await st.removeClips([current.id]); appToast.success(`Discarded ${current.name}`); } catch (e) { loud(e); }
                    }}>Discard clip</button>
                  </div>
                  <div className="trs-row trs-hint" style={{ flexWrap: 'wrap' }}><span><span className="trs-kbd">Space</span> play</span><span><span className="trs-kbd">Enter</span> approve + next</span><span><span className="trs-kbd">←</span> <span className="trs-kbd">→</span> clips</span><span><span className="trs-kbd">X</span> leave out</span></div>
                  {checks.voice && <label className="trs-row" style={{ fontSize: 12 }}><input type="checkbox" checked={current.hasVoice} onChange={(e) => st.updateClip(current.id, { hasVoice: e.target.checked })} />Their voice is heard in this clip</label>}
                  {pv && <div className="trs-row" style={{ gap: 8, marginTop: 'auto', paddingTop: 10, borderTop: '1px solid var(--trs-line)' }}>
                    <button className="trs-btn" data-testid="trs-preview-no" onClick={() => st.answerPreview(false)}>Not yet</button>
                    <button className="trs-btn trs-btn--hi" style={{ flex: 1 }} data-testid="trs-preview-yes" onClick={() => st.answerPreview(true)}>Looks right — caption the other {pv.rest}</button>
                  </div>}
                </div>
                <textarea aria-label="Caption" className="trs-text" style={{ flex: '1 1 300px', minWidth: 0, minHeight: pv ? 220 : 140, fontSize: 13, lineHeight: 1.55, resize: 'vertical' }} value={current.caption}
                  onChange={(e) => st.updateClip(current.id, { caption: e.target.value, captionBy: 'person', reviewed: false })} />
              </div>
            </div>
          )}

          {!st.clips.length && <p className="trs-hint">No clips yet. {actor ? 'Drop the takes of this actor above — single-person shots with their voice work best (20+ clips).' : 'Drop the clips of what this LoRA should learn above (20+ clips).'}</p>}
          <div className="trs-col" style={{ gap: 16 }}>
            {scenes.map((scene) => {
              const cs = shown.filter((c) => c.scene === scene);
              const all = cs.every((c) => sel.has(c.id));
              return (
                <div key={scene} className="trs-col">
                  <div className="trs-row" style={{ paddingBottom: 6, borderBottom: '1px solid var(--trs-line)' }}>
                    <input type="checkbox" aria-label={`Select all of ${scene}`} checked={all}
                      onChange={() => setSel((s) => { const n = new Set(s); for (const c of cs) all ? n.delete(c.id) : n.add(c.id); return n; })} />
                    <strong style={{ fontSize: 12 }}>{scene}</strong><span className="trs-hint">{cs.length} clips</span>
                    <span style={{ flex: '1 1 auto' }} />
                    <button className="trs-btn trs-btn--sm" onClick={() => addDirection(scene)}>Add direction to the scene</button>
                  </div>
                  <div className="trs-grid">
                    {cs.map((c) => {
                      const flag = flagOf(c);
                      return (
                        <div key={c.id} className={`trs-card ${flag ? 'trs-card--warn' : ''} ${sel.has(c.id) ? 'trs-card--sel' : ''}`}>
                          <div className="trs-thumb">
                            <Preview id={c.id} path={c.storagePath} />
                            <label className="trs-chip" style={{ left: 6, top: 6, display: 'flex', gap: 4, alignItems: 'center' }}>
                              <input type="checkbox" checked={sel.has(c.id)} onChange={() => toggle(c.id)} style={{ margin: 0 }} />select
                            </label>
                            <span className="trs-chip" style={{ right: 6, bottom: 6 }}>{c.seconds ? `${c.seconds.toFixed(1)} s` : '— s'}</span>
                          </div>
                          <div className="trs-col" style={{ padding: 8, gap: 6 }}>
                            <div className="trs-row" style={{ justifyContent: 'space-between', fontSize: 11 }}>
                              <span className="trs-mono" style={{ color: 'var(--trs-dim)' }}>{c.name}</span>
                              <span className={c.leftOut ? 'trs-hint' : flag ? 'trs-warn' : c.reviewed ? 'trs-ok' : 'trs-hint'}>
                                {c.leftOut ? 'left out' : flag || (c.reviewed ? 'approved' : 'needs review')}
                              </span>
                            </div>
                            <textarea aria-label={`Caption for ${c.name}`} rows={3} className="trs-text trs-text--fit" value={c.caption}
                              placeholder={`${actor ? 'Close-up, she says "…" quietly, then looks down.' : 'What happens in the clip, in order.'} (No trigger word — training adds ${st.choices.trigger} itself.)`}
                              onChange={(e) => st.updateClip(c.id, { caption: e.target.value, captionBy: 'person', reviewed: false })} />
                            {c.captionError && <div className="trs-err" style={{ fontSize: 11 }}>Caption failed: {c.captionError}</div>}
                            {c.captionBy === 'ai' && !c.reviewed && c.caption && <div className="trs-hint" style={{ fontSize: 11 }}>AI draft — read it, fix it, approve it</div>}
                            <div className="trs-row">
                              <button className="trs-btn trs-btn--sm" style={c.reviewed ? { borderColor: 'var(--trs-ok)', color: 'var(--trs-ok)' } : undefined}
                                disabled={!c.caption.trim() || c.leftOut} onClick={() => st.approve([c.id], !c.reviewed)}>{c.reviewed ? 'Approved ✓' : 'Approve'}</button>
                              <button className="trs-btn trs-btn--sm" onClick={() => st.updateClip(c.id, { leftOut: !c.leftOut })}>{c.leftOut ? 'Put back' : 'Leave out'}</button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <aside className="trs-side">
          <Settings kindWords={kindWords} />
          <div className="trs-panel trs-col trs-gold" style={{ gap: 10 }}>
            <h2 className="trs-h">Ready to train?</h2>
            {lines.map((l) => (
              <div key={l.id} className="trs-row" style={{ alignItems: 'flex-start', fontSize: 12, flexWrap: 'nowrap' }}>
                <span className={l.ok ? 'trs-ok' : 'trs-warn'} style={{ width: 16, flex: '0 0 16px', textAlign: 'center', fontWeight: 700 }}>{l.ok ? '✓' : '!'}</span>
                {l.id === 'gpu' ? <TrainingGpu /> : <span>{l.text}</span>}
              </div>
            ))}
            {checks.person && (
              <label className="trs-row" style={{ alignItems: 'flex-start', fontSize: 12, padding: 8, borderRadius: 4, background: 'var(--trs-rail)', flexWrap: 'nowrap' }}>
                <input type="checkbox" checked={st.consent} onChange={(e) => st.setConsent(e.target.checked)} style={{ marginTop: 2 }} />
                <span>The person in these clips agreed to their face and voice being trained. <span className="trs-hint">Required — kept with the trained version.</span></span>
              </label>
            )}
            <p className="trs-hint" style={{ margin: 0 }}>Runs on your training GPU (your own RunPod account — separate from your shots GPU). 3 reviewed clips are kept out of training to test each version against.</p>
            <button className="trs-btn trs-btn--primary" disabled={!ready} onClick={train} title={notReadyReason(lines) ?? undefined}>
              {ready ? 'Train on my cloud GPU' : 'Finish the checklist to train'}
            </button>
          </div>
        </aside>
    </div>
  );
}

/** A clip's picture: the picked file in this tab, else the saved copy in storage via a short-lived link (owner
 *  2026-11-20: "no preview?" after a reload). Shown only, never saved (durable-media law). */
function Preview({ id, path, vref, big }: { id: string; path?: string; vref?: React.RefObject<HTMLVideoElement | null>; big?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const f = clipFile(id);
    if (f) {
      const u = URL.createObjectURL(f); // shown only, never saved (durable-media law)
      setUrl(u);
      return () => URL.revokeObjectURL(u);
    }
    if (!path) return;
    let live = true;
    clipPreviewUrl(path).then((u) => { if (live) setUrl(u); }, (e: Error) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [id, path]);
  // Owner 2026-11-22 ("can't preview some files… make sure it doesn't happen"): 260 <video>s loading at once made the
  // browser drop some (black tile, the clip itself fine). Only clips near the screen get a video; one that fails or
  // never paints says so with Retry — never a silent black box. The review panel (big) always loads.
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(!!big);
  const [bad, setBad] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (big || !box.current) return;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '600px 0px' });
    io.observe(box.current);
    return () => io.disconnect();
  }, [big, url, bad]);
  if (err) return <span role="alert">Can't show this clip: {err}</span>;
  if (!url) return <span>{path ? <LoadingLine /> : 'Not uploaded yet'}</span>;
  if (bad) return (
    <span role="alert" className="trs-err" style={{ display: 'grid', gap: 6, placeItems: 'center', padding: 12 }}>
      The picture didn't load ({bad}) — the clip itself is safe.
      <button className="trs-btn trs-btn--sm" onClick={() => { setBad(null); setTries((t) => t + 1); }}>Retry</button>
    </span>
  );
  return (
    <span ref={box} style={{ display: 'block', width: '100%', height: big ? undefined : '100%', aspectRatio: '16 / 9', background: '#000' }}>
      {near && <video key={tries} ref={vref} src={`${url}#t=0.1`} controls preload="metadata" playsInline // #t=0.1 = paint the first picture, not black
        style={{ width: '100%', height: '100%' }}
        onError={(e) => setBad(`browser error ${e.currentTarget.error?.code ?? '?'}`)}
        onLoadedData={(e) => { if (!e.currentTarget.videoWidth) setBad('no picture'); }} />}
    </span>
  );
}

function Settings({ kindWords }: { kindWords: string }) {
  const st = useTrainingStore();
  const set = (patch: Parameters<typeof st.setChoices>[0]) => { try { st.setChoices(patch); } catch (e) { appToast.error((e as Error).message); } };
  const seg = <T extends string>(val: T | undefined, opts: [T, string][], on: (v: T) => void) => (
    <div className="trs-seg" role="group">
      {opts.map(([id, label]) => <button key={id} aria-pressed={val === id} className={`trs-btn ${val === id ? 'trs-btn--on' : ''}`} onClick={() => on(id)}>{label}</button>)}
    </div>
  );
  return (
    <div className="trs-panel trs-col" style={{ gap: 16 }}>
      <h2 className="trs-h">Settings</h2>
      <div className="trs-col">
        <Label help="preset">What to train</Label>
        {/* the kind was picked in "What do you want to train?" — said once here; Change = that same menu (owner 2026-11-20) */}
        <div className="trs-row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }} data-train-kind-line="">
          <span style={{ fontWeight: 700 }}>{kindWords}</span>
          <button className="trs-btn trs-btn--sm" onClick={openTrainKindMenu}>+ New LoRA</button>
        </div>
      </div>
      <label className="trs-col" style={{ gap: 4 }}><Label help="trigger">Trigger word</Label>
        <input className="trs-input trs-mono" value={st.choices.trigger} onChange={(e) => {
          const v = e.target.value.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32);
          if (v.length >= 2) set({ trigger: v });
        }} />
      </label>
      <div className="trs-col" style={{ gap: 4 }}><Label help="length">Length of training</Label>
        {seg(st.choices.length, [['short', 'Short'], ['normal', 'Normal'], ['long', 'Long']], (v) => set({ length: v, steps: undefined }))}</div>
      <div className="trs-col" style={{ gap: 4 }}><Label help="strength">Strength</Label>
        {seg(st.choices.strength, [['light', 'Light'], ['normal', 'Normal'], ['strong', 'Strong']], (v) => set({ strength: v, rank: undefined, alpha: undefined }))}</div>
      <AdvancedSettings />
    </div>
  );
}

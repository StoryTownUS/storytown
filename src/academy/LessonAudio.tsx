"use client";
import { useEffect, useRef, useState } from "react";
import type { Lesson } from "./content/curriculum";
import { narrationChunks } from "./narration-text";
import { getProviderConfig } from "@/lib/providerStore";
import { getAuthHeaders } from "@/lib/getAuthHeaders";

import { StSelect } from '@/components/ui/select';
const engines = {openaiKey:"OpenAI",elevenlabsKey:"ElevenLabs",minimaxKey:"MiniMax",falKey:"fal"} as const;
type Engine = keyof typeof engines;
type Status = "Stopped" | "Starting" | "Playing" | "Paused" | "Generating" | "Ready" | "Finished" | "Error";

export default function LessonAudio({lesson}:{lesson:Lesson}) {
  const [native, setNative] = useState(false), [voices,setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voice,setVoice] = useState(""), [mode,setMode] = useState<"device"|"provider">("device");
  const [engine,setEngine] = useState<Engine>("openaiKey"), [keys,setKeys] = useState<Engine[]>([]);
  const [section,setSection] = useState("all"), [rate,setRate] = useState(1);
  const [status,setStatus] = useState<Status>("Stopped"), [error,setError] = useState("");
  const [position,setPosition] = useState(0), [total,setTotal] = useState(0);
  const audio = useRef<HTMLAudioElement|null>(null), utterance = useRef<SpeechSynthesisUtterance|null>(null);
  const token = useRef(0), chunks = useRef<string[]>([]), index = useRef(0);
  const request = useRef<AbortController|null>(null), timer = useRef<ReturnType<typeof setTimeout>|null>(null);
  const cache = useRef(new Map<string,string>()), speed = useRef(rate);
  const playbackRun = useRef(-1);
  speed.current = rate;
  const busy = ["Starting","Playing","Paused","Generating","Ready"].includes(status);
  function clearTimer(){if(timer.current) clearTimeout(timer.current);timer.current=null;}
  function cleanup(){token.current++;playbackRun.current=-1;request.current?.abort();request.current=null;clearTimer();audio.current?.pause();if(audio.current){audio.current.removeAttribute("src");audio.current.load();}if(typeof window!=="undefined"&&"speechSynthesis" in window)window.speechSynthesis.cancel();utterance.current=null;}
  function stop(){cleanup();setStatus("Stopped");setError("");}
  useEffect(()=>{
    setNative("speechSynthesis" in window && "SpeechSynthesisUtterance" in window);
    const refresh=()=>{if("speechSynthesis" in window)setVoices(window.speechSynthesis.getVoices());};
    const refreshKeys=()=>{const cfg=getProviderConfig();setKeys((Object.keys(engines) as Engine[]).filter(k=>!!cfg[k]?.trim()));};
    refresh();refreshKeys();
    window.speechSynthesis?.addEventListener("voiceschanged",refresh);
    window.addEventListener("provider-keys-changed",refreshKeys);window.addEventListener("focus",refreshKeys);window.addEventListener("storage",refreshKeys);
    return ()=>{cleanup();window.speechSynthesis?.removeEventListener("voiceschanged",refresh);window.removeEventListener("provider-keys-changed",refreshKeys);window.removeEventListener("focus",refreshKeys);window.removeEventListener("storage",refreshKeys);cache.current.clear();};
    // Cleanup owns only this mounted lesson player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  function fail(message:string){cleanup();setError(message);setStatus("Error");}
  function speakChunk(run:number){
    if(run!==token.current)return;
    if(index.current>=chunks.current.length){setStatus("Finished");return;}
    setPosition(index.current+1);setStatus("Starting");
    const u=new SpeechSynthesisUtterance(chunks.current[index.current]);utterance.current=u;
    u.rate=speed.current;u.lang="en-US";
    const selected=voices.find(v=>v.voiceURI===voice)||voices.find(v=>v.lang.toLowerCase().startsWith("en")&&v.localService)||voices.find(v=>v.lang.toLowerCase().startsWith("en"));
    if(selected){u.voice=selected;u.lang=selected.lang;}
    u.onstart=()=>{if(run!==token.current)return;clearTimer();setStatus("Playing");};
    u.onend=()=>{if(run!==token.current)return;clearTimer();index.current++;speakChunk(run);};
    u.onerror=e=>{if(run!==token.current)return;fail(`Device narration failed (${e.error}). Try a different installed voice or choose saved API keys.`);};
    timer.current=setTimeout(()=>{if(run!==token.current)return;token.current++;window.speechSynthesis.cancel();fail("Your device did not start speaking. Choose another voice, check device volume, or use saved API keys.");},8000);
    try{window.speechSynthesis.resume();window.speechSynthesis.speak(u);}catch{fail("Device speech could not start. Try saved API keys.");}
  }
  async function playAudio(run:number){
    if(run!==token.current||!audio.current)return;
    try{audio.current.playbackRate=speed.current;await audio.current.play();if(run===token.current)setStatus("Playing");}
    catch{if(run===token.current){setStatus("Ready");setError("Audio is ready. Tap Play generated audio to allow playback on this device.");}}
  }
  async function providerChunk(run:number){
    if(run!==token.current)return;
    if(index.current>=chunks.current.length){setStatus("Finished");return;}
    setPosition(index.current+1);setError("");setStatus("Generating");
    const text=chunks.current[index.current];const cacheKey=`${engine}:${text}`;
    try{
      let url=cache.current.get(cacheKey);
      if(!url){
        const key=getProviderConfig()[engine]?.trim();
        if(!key)throw new Error(`Add your ${engines[engine]} key in StoryTown Settings → Access, then return here. Keys are saved per browser/account.`);
        const controller=new AbortController();request.current=controller;
        const headers=await getAuthHeaders();if(run!==token.current)return;
        const res=await fetch("/api/route-voice",{method:"POST",headers,signal:controller.signal,body:JSON.stringify({capability:"text-to-speech",text,providerKeys:{[engine]:key},task:"academy-read-aloud"})});
        const data=await res.json();if(run!==token.current)return;
        if(!res.ok)throw new Error(typeof data?.error==="string"?data.error:`Voice generation failed (HTTP ${res.status}).`);
        if(typeof data.audioUrl!=="string"||!(/^(https:\/\/|data:audio\/)/.test(data.audioUrl)))throw new Error("The voice provider returned no playable audio.");
        url=String(data.audioUrl);cache.current.set(cacheKey,url);
      }
      if(run!==token.current||!audio.current)return;
      playbackRun.current=run;audio.current.src=url!;setStatus("Ready");await playAudio(run);
    }catch(e){if(run!==token.current)return;fail(e instanceof Error?e.message:"Voice generation failed. Try again explicitly; requests are never retried automatically.");}
  }
  function start(){
    if(status==="Paused"){
      if(mode==="device"){window.speechSynthesis.resume();setStatus("Playing");}else void playAudio(token.current);return;
    }
    cleanup();setError("");index.current=0;
    chunks.current=narrationChunks(lesson,section,mode==="device"?350:2400);setTotal(chunks.current.length);
    if(!chunks.current.length){fail("There is no narration in this section.");return;}
    if(mode==="device")speakChunk(token.current);else void providerChunk(token.current);
  }
  return <div className="aca-resource aca-teaching" aria-label="Lesson audio player">
    <h2>Listen to the lesson</h2>
    <p>Read the full lesson or choose a section. Code stays on the page; narration reads the prose.</p>
    <label>Narration <StSelect aria-label="Narration source" disabled={busy} value={mode} onChange={e=>{stop();setMode(e.target.value as "device"|"provider");}}><option value="device">Device voice · free</option><option value="provider">Saved API keys · provider credits</option></StSelect></label>
    <label>Section <StSelect aria-label="Narration section" disabled={busy} value={section} onChange={e=>setSection(e.target.value)}><option value="all">Whole lesson</option>{lesson.sections.map(s=><option value={s.id} key={s.id}>{s.title}</option>)}</StSelect></label>
    {mode==="device"?<label>Voice <StSelect aria-label="Device voice" value={voice} disabled={busy} onChange={e=>setVoice(e.target.value)}><option value="">Automatic English voice</option>{voices.map(v=><option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}</StSelect></label>:<>
      <label>Provider <StSelect aria-label="Narration provider" value={engine} disabled={busy} onChange={e=>setEngine(e.target.value as Engine)}>{(Object.keys(engines) as Engine[]).map(k=><option key={k} value={k}>{engines[k]}{keys.includes(k)?" · saved key":" · no saved key"}</option>)}</StSelect></label>
      <p>Uses your selected provider’s saved StoryTown key and credits. Only lesson prose is sent; notes are excluded. Audio is generated in parts and reused while this player stays open. Stop prevents further parts; a request already sent may still be charged.</p>
      {!keys.includes(engine)&&<p>Add this provider key in StoryTown Settings → Access on this browser/account. This player cannot access keys from your ChatGPT account.</p>}
    </>}
    <label>Speed <StSelect aria-label="Listening speed" value={rate} disabled={mode==="device"&&busy} onChange={e=>{const r=Number(e.target.value);setRate(r);if(audio.current)audio.current.playbackRate=r;}}>{[.8,1,1.25,1.5].map(r=><option value={r} key={r}>{r}×</option>)}</StSelect></label>
    <div className="aca-actions">
      <button disabled={(mode==="device"&&!native)||["Starting","Playing","Generating","Ready"].includes(status)} onClick={start}>{status==="Paused"?"Resume":mode==="provider"?"Listen with saved key · uses credits":"Listen to lesson"}</button>
      <button disabled={status!=="Playing"} onClick={()=>{if(mode==="device")window.speechSynthesis.pause();else audio.current?.pause();setStatus("Paused");}}>Pause</button>
      <button onClick={stop} disabled={status==="Stopped"}>Stop</button>
      {mode==="provider"&&status==="Ready"&&<button onClick={()=>void playAudio(token.current)}>Play generated audio</button>}
      {mode==="provider"&&status==="Error"&&<button onClick={()=>{cache.current.delete(`${engine}:${chunks.current[index.current]}`);void providerChunk(token.current);}}>Retry this part · may use credits</button>}
    </div>
    {mode==="provider"&&<audio ref={audio} controls preload="none" style={{width:"100%"}} onEnded={()=>{if(playbackRun.current!==token.current)return;playbackRun.current=-1;index.current++;void providerChunk(token.current);}} onPlay={()=>{if(playbackRun.current===token.current)setStatus("Playing");}} onPause={()=>{if(playbackRun.current===token.current)setStatus(s=>s==="Playing"?"Paused":s);}} onError={()=>{if(playbackRun.current===token.current)fail("Generated audio could not be loaded. Stop and retry explicitly, or use device narration.");}}/>}
    <p role="status">{status}{total>0?` · part ${position} of ${total}`:""}</p>
    {error&&<p role="alert">{error}</p>}
    {mode==="device"&&!native&&<p>This browser does not offer device speech. Choose saved API keys or download the lesson text.</p>}
  </div>;
}

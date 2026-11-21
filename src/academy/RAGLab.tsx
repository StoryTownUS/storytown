"use client";
import { useState } from "react";
import { cosine, lexicalRetrieval, ragQueries } from "./rag-math";

import { StSelect } from '@/components/ui/select';
export function RAGPipeline() {
  return <figure className="aca-resource aca-teaching" aria-label="Indexing and retrieval are separate from generation">
    <figcaption><strong>Two paths, one evidence boundary</strong></figcaption>
    <ol><li>Indexing: source records → meaningful chunks + provenance → embeddings + index.</li>
      <li>Retrieval: request → query representation → candidates → filters and reranking.</li>
      <li>Evidence enters active context alongside the current project’s approved instructions.</li>
      <li>Model proposes an answer → filmmaker judges it → application enforces approval before action.</li></ol>
    <p>External records and the index stay outside model weights. This diagram describes a pipeline; it does not run a model or train one.</p>
  </figure>;
}

export function VectorLab() {
  const [angle, setAngle] = useState(14), [length, setLength] = useState(1);
  const radians = angle * Math.PI / 180;
  const b = [length * Math.cos(radians), length * Math.sin(radians)];
  const a = [.9, .1];
  const score = cosine(a, b);
  const x = (v: number) => 170 + v * 90, y = (v: number) => 170 - v * 90;
  return <div className="aca-resource aca-teaching">
    <h3>Move a vector. Watch the angle, not the length.</h3>
    <p>Simplified geometry with hand-assigned coordinates. These are not learned text embeddings; the axes have no cinematic meaning.</p>
    <svg viewBox="0 0 340 340" role="img" aria-label={`Reference vector A is 0.9, 0.1. Vector B angle ${angle} degrees, length ${length}. Cosine ${score?.toFixed(3) ?? "undefined"}.`} style={{width:"100%",maxWidth:380,background:"#111c21",borderRadius:12}}>
      <line x1="10" y1="170" x2="330" y2="170" stroke="#5c727c" />
      <line x1="170" y1="10" x2="170" y2="330" stroke="#5c727c" />
      <circle cx="170" cy="170" r="90" fill="none" stroke="#344750" strokeDasharray="4 4" />
      <line x1="170" y1="170" x2={x(a[0])} y2={y(a[1])} stroke="#f4bf73" strokeWidth="4" />
      <circle cx={x(a[0])} cy={y(a[1])} r="5" fill="#f4bf73" />
      <text x={x(a[0])+8} y={y(a[1])+16} fill="#f4bf73">A</text>
      <line x1="170" y1="170" x2={x(b[0])} y2={y(b[1])} stroke="#74d3ca" strokeWidth="3" />
      <circle cx={x(b[0])} cy={y(b[1])} r="5" fill="#74d3ca" />
      <text x={Math.min(320,x(b[0])+8)} y={Math.max(16,y(b[1])-8)} fill="#74d3ca">B</text>
    </svg>
    <label>Direction: {angle}° <input aria-label="Vector B direction" type="range" min="-180" max="180" value={angle} onChange={e=>setAngle(Number(e.target.value))}/></label>
    <label>Length: {length.toFixed(1)} <input aria-label="Vector B length" type="range" min="0" max="1.5" step="0.1" value={length} onChange={e=>setLength(Number(e.target.value))}/></label>
    <p role="status">Cosine similarity: <strong>{score === null ? "undefined (zero-length vector)" : score.toFixed(3)}</strong>. This is not a probability.</p>
    <div className="aca-actions"><button onClick={()=>{setAngle(Math.atan2(.2,.8)*180/Math.PI);setLength(Math.hypot(.8,.2));}}>Static composition example</button>
      <button onClick={()=>{setAngle(Math.atan2(.9,.1)*180/Math.PI);setLength(Math.hypot(.1,.9));}}>Chaotic movement example</button></div>
    <p>Try changing length while keeping direction fixed. Then set length to zero. A zero vector has no direction.</p>
  </div>;
}

export function RetrievalLab() {
  const [query, setQuery] = useState(0), [fitQuery, setFitQuery] = useState(true), [k, setK] = useState(2);
  const [relevant, setRelevant] = useState<number[]>([0,2]);
  const rows = lexicalRetrieval(ragQueries[query], fitQuery);
  const selected = rows.filter(r=>r.score>0).slice(0,k);
  const hits = selected.filter(r=>relevant.includes(r.id)).length;
  return <div className="aca-resource aca-teaching">
    <h3>Inspect the evidence before judging the shot.</h3>
    <p>Actual TF-IDF + cosine in your browser for four fixed English memories. No learned embedding model, reranker, API call or model training.</p>
    <label>Query <StSelect aria-label="Retrieval query" value={query} onChange={e=>setQuery(Number(e.target.value))}>{ragQueries.map((q,i)=><option key={q} value={i}>{q}</option>)}</StSelect></label>
    <label><input type="checkbox" checked={fitQuery} onChange={e=>setFitQuery(e.target.checked)}/> Fit vocabulary on documents + query (supplied Python example)</label>
    <p>Uncheck to fit documents once and transform the query. The default word tokenizer does not equate “isolated” with “isolation.”</p>
    <label>Maximum results: {k} <input aria-label="Maximum retrieval results" type="range" min="1" max="4" value={k} onChange={e=>setK(Number(e.target.value))}/></label>
    <ol>{rows.map(r=><li key={r.id}>
      <p>{r.text}</p><meter min="0" max="1" value={r.score} aria-label={`Memory ${r.id+1} cosine`}/>{" "}<strong>{r.score.toFixed(3)}</strong>
      <p>Exact shared tokens: {r.shared.join(", ") || "none"}. {selected.includes(r) ? "Selected as evidence." : "Not selected."}</p>
      <label><input type="checkbox" checked={relevant.includes(r.id)} onChange={e=>setRelevant(e.target.checked ? [...relevant,r.id] : relevant.filter(id=>id!==r.id))}/> I judge this memory relevant</label>
    </li>)}</ol>
    <p role="status">{selected.length === 0 ? "No positive lexical matches. All-zero ties are not useful evidence; the original Python still prints them in source order." : `${selected.length} positive matches selected.`}</p>
    <p>Precision: {selected.length ? `${hits}/${selected.length}` : "undefined (no results)"}. Recall: {relevant.length ? `${hits}/${relevant.length}` : "undefined (no relevant labels)"}.</p>
    <p>The initial labels are illustrative judgments you can change, not ground truth from a study. Scores rank lexical overlap; they do not authorize a camera choice or override the current visual bible.</p>
  </div>;
}

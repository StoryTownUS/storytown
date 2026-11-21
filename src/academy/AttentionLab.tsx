"use client";
import {useState} from "react";
import {attentionRow,attentionKeys,attentionValues} from "./attention-lab";
import { StSelect } from '@/components/ui/select';
export default function AttentionLab(){
 const [query,setQuery]=useState([1,0]),[position,setPosition]=useState(1),[causal,setCausal]=useState(true);
 const r=attentionRow(query,position,causal);
 return <div className="aca-resource aca-teaching"><p className="aca-kicker">ONE ATTENTION ROW · HAND-ASSIGNED VECTORS</p><h3>Score, mask, normalize, combine</h3><p>Three positions A, B and C have fixed keys and values below. You choose a two-number query. Scores are query dot key divided by √2. Softmax runs over allowed positions; a causal mask excludes future positions. No embeddings or projections are learned here.</p>
 {[0,1].map(i=><div key={i}><label htmlFor={`attention-q-${i}`}>Query component {i+1}: {query[i].toFixed(1)}</label><input id={`attention-q-${i}`} type="range" min="-2" max="2" step="0.1" value={query[i]} onChange={e=>setQuery(query.map((v,j)=>j===i?Number(e.target.value):v))} style={{width:"100%"}}/></div>)}
 <label htmlFor="attention-position">Query position</label>{" "}<StSelect id="attention-position" value={position} onChange={e=>setPosition(Number(e.target.value))}>{["A","B","C"].map((s,i)=><option key={s} value={i}>{s}</option>)}</StSelect>{" "}<label><input type="checkbox" checked={causal} onChange={e=>setCausal(e.target.checked)}/> Causal mask</label>
 <div style={{display:"grid",gap:12}}>{["A","B","C"].map((s,i)=><div className="aca-resource" key={s}><strong>Position {s}</strong><p>Key: [{attentionKeys[i].join(", ")}]. Value: [{attentionValues[i].join(", ")}]. Score: {r.scores[i].toFixed(3)}.</p><p>{r.allowed[i]?"Allowed":"Future position: masked"}. Weight: {(r.weights[i]*100).toFixed(2)}%.</p><progress aria-label={`Attention weight ${s}`} value={r.weights[i]} max={1} style={{width:"100%"}}/></div>)}</div>
 <p role="status">Weights sum to {r.weights.reduce((a,b)=>a+b,0).toFixed(6)}. Weighted value output: [{r.output.map(v=>v.toFixed(3)).join(", ")}].</p>
 <button onClick={()=>{setQuery([1,0]);setPosition(1);setCausal(true);}}>Reset attention</button>
 <p className="aca-footnote">Changing the query position changes which positions the mask allows; the two query numbers remain yours to set. A real model obtains Q, K and V from learned projections. This is one arithmetic row, not a transformer, a trained relevance model, a probability of correctness or a faithful explanation of model reasoning. Turning masking off demonstrates unmasked self-attention, not valid future access for autoregressive next-token prediction.</p></div>;
}

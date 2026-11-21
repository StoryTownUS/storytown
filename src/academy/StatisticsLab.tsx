"use client";
import {useState} from "react";
import {downloadText} from "./progress";
import {bootstrapDifferences,falsePositiveChance,parsePairedRows,statisticsRows,summarizeDifferences,type PairedRow} from "./statistics-lab";
export function PairedStatisticsLab() {
  const [text,setText]=useState(JSON.stringify(statisticsRows,null,2));
  const [rows,setRows]=useState<PairedRow[]|null>(null);
  const [seed,setSeed]=useState("42"),[error,setError]=useState("");
  const [boot,setBoot]=useState<ReturnType<typeof bootstrapDifferences>|null>(null);
  const stats=rows?summarizeDifferences(rows):null;
  function analyze(){try{setRows(parsePairedRows(text));setError("");setBoot(null);}catch(e){setRows(null);setBoot(null);setError(e instanceof Error?e.message:"Invalid data.");}}
  function bootstrap(){try{if(!rows)return;if(!seed.trim())throw Error("Enter a seed.");setBoot(bootstrapDifferences(rows,Number(seed)));setError("");}catch(e){setBoot(null);setError(e instanceof Error?e.message:"Could not resample.");}}
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">FICTIONAL PAIRED SCORES · NO AI CALLS</p><h3>See the differences, then estimate their uncertainty</h3>
    <p>These ten pairs match Part 16. Each ID must identify a distinct row. Distinct IDs do not prove statistical independence. The calculations below assume the rows are independent units from the population of interest.</p>
    <label htmlFor="stats-pairs">Paired scores (JSON, 0–10 scale)</label>
    <textarea id="stats-pairs" rows={14} maxLength={15000} spellCheck={false} value={text} onChange={e=>{setText(e.target.value);setRows(null);setBoot(null);setError("");}} style={{width:"100%",boxSizing:"border-box",fontFamily:"monospace"}}/>
    <div className="aca-actions"><button onClick={analyze}>Calculate paired statistics</button><button onClick={()=>{setText(JSON.stringify(statisticsRows,null,2));setRows(null);setBoot(null);setError("");setSeed("42");}}>Reset paired scores</button></div>
    {error&&<p role="alert">{error}</p>}
    {stats&&<div role="status" className="aca-feedback">
      <p><strong>Mean difference: {stats.mean.toFixed(3)} score points.</strong> Rows: {stats.n}.</p>
      <p>Sample SD of differences: <strong>{stats.sd.toFixed(3)}</strong> · SE of their mean under independent-row assumptions: <strong>{stats.se.toFixed(3)}</strong>.</p>
      <p>SD describes observed spread. SE estimates precision of the mean under those assumptions. Neither establishes a causal effect.</p>
      <p>Paired d_z: {stats.dz===null?"undefined: sample SD is zero":stats.dz.toFixed(3)}. Raw improvement is usually easier to interpret.</p>
      <div style={{display:"grid",gap:8}}>{rows!.map((row,i)=><div key={row.id}><span>{row.id}: {stats.differences[i].toFixed(2)} points</span><div style={{height:8,background:"rgba(150,150,150,.2)"}}><div style={{height:"100%",width:`${Math.abs(stats.differences[i])*10}%`,background:stats.differences[i]<0?"#d49c80":"#91b99a"}}/></div></div>)}</div>
      <p className="aca-footnote">Bar length is absolute change on a 0–10 scale; the signed number shows improvement or deterioration. No p-value or formal hypothesis test is computed.</p>
      <h4>Resample paired differences with replacement</h4>
      <label htmlFor="stats-seed">Browser resampling seed</label>{" "}<input id="stats-seed" type="number" min="0" max="4294967295" value={seed} onChange={e=>{setSeed(e.target.value);setBoot(null);setError("");}}/>
      <button onClick={bootstrap}>Build 10,000 bootstrap resamples</button>
      {boot&&<div className="aca-resource">
        <p><strong>Approximate percentile interval: [{boot.lower.toFixed(3)}, {boot.upper.toFixed(3)}]</strong> score points.</p>
        <p>First resample IDs (repeats are allowed): {boot.firstIds.join(", ")}. Mean: {boot.firstMean.toFixed(3)}.</p>
        <p>This uses sorted zero-based indices 250 and 9749, as in the supplied Python. The browser PRNG differs from Python’s; equal seeds do not imply identical cross-language draws.</p>
        <p>{stats.sd<1e-12?"All observed differences are the same. A collapsed bootstrap interval does not prove zero population uncertainty.":"Coverage is not guaranteed, especially for tiny or unrepresentative samples. Including or excluding zero does not prove the presence or absence of learning."}</p>
      </div>}
      <button onClick={()=>downloadText("academy-3.3-statistics-report.json",JSON.stringify({analysisVersion:"paired-scenes-v1",scale:"0–10",rows,statistics:stats,bootstrap:boot,assumptions:"independent paired rows; sampling and dependencies not verified",modelRun:false},null,2))}>Export analysis recipe</button>
    </div>}
    <p>Try making one memory score lower than its baseline. Then try equal differences for every scene. Keep negative cases and report degenerate statistics honestly.</p>
    <p className="aca-footnote">This is not a research-grade analysis service. Repeated calls, scenes from one film, and multiple ratings can be correlated; do not treat them as extra independent scenes. No cluster bootstrap is implemented here. More resamples do not create more original evidence. Edits are temporary; export or save observations in your notebook.</p>
  </div>;
}
export function MultipleComparisonsLab(){const [tests,setTests]=useState(20);const chance=falsePositiveChance(tests);return <div className="aca-resource aca-teaching"><p className="aca-kicker">EXACT PROBABILITY UNDER STATED ASSUMPTIONS</p><h3>More tests, more chances for a false alarm</h3><label htmlFor="stats-tests">Independent tests: {tests}</label><input id="stats-tests" type="range" min="1" max="40" value={tests} onChange={e=>setTests(Number(e.target.value))} style={{width:"100%"}}/><p role="status">Chance of at least one false positive: <strong>{(chance*100).toFixed(1)}%</strong>.</p><div style={{height:14,background:"rgba(150,150,150,.2)"}}><div style={{height:"100%",width:`${chance*100}%`,background:"#d49c80"}}/></div><p>Calculation: 1 − 0.95^{tests}. Every null must be true, tests must be independent, and each test must have a valid 5% false-positive rate. Dependence changes this calculation.</p><p className="aca-footnote">This is not the probability that a particular result or hypothesis is false. Preregistration alone does not mathematically remove multiplicity; specify appropriate error control and independent confirmation.</p></div>;}

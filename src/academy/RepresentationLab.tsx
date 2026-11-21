"use client";
import { useState } from "react";
import { compareSceneFeatures, featureLabels, sceneFeatures, translatedBlocking, type Point } from "./representation-lab";

import { StSelect } from '@/components/ui/select';
export function BlockingTransformLab() {
  const [shift, setShift] = useState(0);
  const [moveAll, setMoveAll] = useState(true);
  const geometry = translatedBlocking(shift, moveAll);
  const px = (p: Point) => 20 + p.x * 10;
  const py = (p: Point) => 95 - p.y * 10;
  const objects = [
    { id: "camera", label: "Camera", point: geometry.camera, color: "#8aa9cd" },
    { id: "actor-a", label: "Actor A", point: geometry.actorA, color: "#91b99a" },
    { id: "actor-b", label: "Actor B", point: geometry.actorB, color: "#d8b489" },
  ];
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">EXACT 2D COORDINATE ARITHMETIC · NOT A LEARNED MODEL</p>
    <h3>Move the scene. Watch what stays and what changes.</h3>
    <label htmlFor="representation-transform">Transformation</label>{" "}
    <StSelect style={{ maxWidth: "100%" }} id="representation-transform" value={moveAll ? "all" : "actor"} onChange={e => setMoveAll(e.target.value === "all")}>
      <option value="all">Translate camera and both actors together</option>
      <option value="actor">Move only Actor A</option>
    </StSelect>
    <p><label htmlFor="representation-shift">Move right: {shift.toFixed(1)} meters</label><input id="representation-shift" type="range" min="0" max="4" step="0.5" value={shift} onChange={e => setShift(Number(e.target.value))} style={{ width: "100%" }} /></p>
    <svg viewBox="0 0 160 120" role="img" aria-label="Top-down schematic of camera and actor positions; exact coordinates are listed below" style={{ width: "100%", maxHeight: 320, background: "rgba(150,150,150,.08)", borderRadius: 12 }}>
      <path d="M 20 95 H 150 M 20 95 V 10" stroke="currentColor" opacity=".4" fill="none" />
      <text x="143" y="111" fontSize="6" fill="currentColor">x (m)</text><text x="3" y="8" fontSize="6" fill="currentColor">y (m)</text>
      <line x1={px(geometry.camera)} y1={py(geometry.camera)} x2={px(geometry.actorA)} y2={py(geometry.actorA)} stroke="#91b99a" strokeWidth="0.8" strokeDasharray="2 2" />
      {objects.map(o => <g key={o.id}><circle cx={px(o.point)} cy={py(o.point)} r="3" fill={o.color} /><text x={px(o.point)} y={py(o.point)+(o.id === "actor-b" ? 10 : -6)} textAnchor="middle" fontSize="6" fill="currentColor">{o.label}</text></g>)}
    </svg>
    <ul>{objects.map(o => <li key={o.id}>{o.label}: absolute ({o.point.x.toFixed(1)}, {o.point.y.toFixed(1)}) m.</li>)}</ul>
    <div role="status" className="aca-feedback">
      <p>Actor A relative to camera: <strong>({geometry.relativeA.x.toFixed(1)}, {geometry.relativeA.y.toFixed(1)}) m</strong>. Distance: <strong>{geometry.distanceA.toFixed(3)} m</strong>.</p>
      <p>{moveAll ? "Relative displacement and distance are invariant under this whole-arrangement translation. Absolute positions change by the translation: they are equivariant." : "Moving only Actor A changes its relationship to the camera. A representation that ignores that change would discard relevant geometry."}</p>
    </div>
    <p>Try a 3-meter translation of everything, then switch to moving only Actor A. In the second case, relative x changes from 2 to 5 meters.</p>
    <p className="aca-footnote">Schematic positions only: no lens, field-of-view, walls, occlusion, blocking validation or artistic recommendation is calculated. Axes use a fixed plotting margin; the listed coordinates are authoritative. Real-world constraints can make an otherwise valid geometric translation unsuitable. No StoryTown Coverage data is changed.</p>
  </div>;
}

export function FeatureSimilarityLab() {
  const [preset, setPreset] = useState<keyof typeof sceneFeatures>("comedy_scene");
  const [values, setValues] = useState<number[]>([...sceneFeatures.comedy_scene]);
  const [scale, setScale] = useState(1);
  const r = compareSceneFeatures(values, scale);
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">HAND-ASSIGNED FEATURES · NO EMBEDDING MODEL OR TRAINING</p>
    <h3>Similar direction does not mean the same dramatic situation</h3>
    <p>The reference is drama_scene [0.8, 0.9, 0.7]. These three named dimensions were chosen by a person. They are not discovered representations or calibrated probabilities.</p>
    <label htmlFor="representation-preset">Start from the supplied scene</label>{" "}
    <StSelect style={{ maxWidth: "100%" }} id="representation-preset" value={preset} onChange={e => { const id = e.target.value as keyof typeof sceneFeatures; setPreset(id); setValues([...sceneFeatures[id]]); setScale(1); }}>
      {Object.keys(sceneFeatures).map(id => <option key={id} value={id}>{id}</option>)}
    </StSelect>
    {featureLabels.map((label, i) => <p key={label}><label htmlFor={`representation-feature-${i}`}>{label}: {values[i].toFixed(2)}</label><input id={`representation-feature-${i}`} type="range" min="0" max="1" step="0.05" value={values[i]} onChange={e => setValues(values.map((x,j) => i === j ? Number(e.target.value) : x))} style={{ width: "100%" }} /></p>)}
    <label htmlFor="representation-scale">Multiply all candidate values: ×{scale.toFixed(1)}</label><input id="representation-scale" type="range" min="0" max="2" step="0.1" value={scale} onChange={e => setScale(Number(e.target.value))} style={{ width: "100%" }} />
    <div role="status" className="aca-feedback">
      <p>Candidate vector: [{r.vector.map(x => x.toFixed(2)).join(", ")}].</p>
      <p>Cosine similarity: <strong>{r.cosine === null ? "undefined for a zero vector" : r.cosine.toFixed(3)}</strong>.</p>
      <p>Candidate magnitude: {r.magnitude.toFixed(3)}. Euclidean distance to reference: {r.distance.toFixed(3)}.</p>
      {r.cosine === null && <p>The supplied Python returns 0.0 for a zero norm as a convention. Geometrically cosine similarity is undefined there; this lab makes that distinction explicit.</p>}
    </div>
    <div style={{ display: "grid", gap: 12 }}>
      {featureLabels.map((label,i) => <div key={label}><small>{label} · blue reference / green candidate (display range 0–2)</small>
        <div style={{ height: 6, background: "rgba(150,150,150,.15)" }}><div style={{ height: "100%", width: `${r.reference[i]*50}%`, background: "#8aa9cd" }} /></div>
        <div style={{ height: 6, marginTop: 3, background: "rgba(150,150,150,.15)" }}><div style={{ height: "100%", width: `${r.vector[i]*50}%`, background: "#91b99a" }} /></div>
      </div>)}
    </div>
    <p>Multiply a nonzero candidate by 0.5, then 2.0. Its cosine stays the same while magnitude and Euclidean distance change. This metric ignores positive rescaling; that can discard a distinction you care about.</p>
    <p className="aca-footnote">Euclidean distance and magnitude are added comparisons, not replacements proven useful for filmmaking. No metric here establishes relevance, artistic appropriateness or learned transfer. Values above 1 after scaling are geometric test values, not validated feature ratings. Changing a hand-assigned vector does not update model parameters.</p>
  </div>;
}

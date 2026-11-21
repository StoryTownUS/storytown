"use client";
import {useState} from "react";
import {scalarStep, trainEpochs} from "./training-lab";
export default function TrainingLab(){
 const [weight,setWeight]=useState(0.5),[rate,setRate]=useState(0.1),[steps,setSteps]=useState(0);
 const [trained,setTrained]=useState<ReturnType<typeof trainEpochs>|null>(null);
 const r=scalarStep(weight,rate);
 return <div className="aca-resource aca-teaching"><p className="aca-kicker">ONE WEIGHT · ACTUAL GRADIENT UPDATE</p><h3>Train y-hat = w × x</h3><p>The fixed example is x = 2, target = 4. Squared loss = (w × 2 − 4)². Gradient = 2 × (w × 2 − 4) × 2. This browser computes the derivative formula and updates a scalar parameter; it does not train StoryTown’s foundation model.</p>
 <label htmlFor="training-rate">Learning rate: {rate.toFixed(2)}</label><input id="training-rate" type="range" min="0" max="0.5" step="0.01" value={rate} onChange={e=>setRate(Number(e.target.value))} style={{width:"100%"}}/>
 <div role="status"><p>Completed updates: {steps}. Current weight: <strong>{weight.toFixed(6)}</strong>.</p><p>Prediction: {r.prediction.toFixed(6)}. Loss before next update: {r.loss.toFixed(6)}.</p><p>Gradient: {r.gradient.toFixed(6)}. Proposed weight: {r.nextWeight.toFixed(6)}. Loss after next update: {r.nextLoss.toFixed(6)}.</p></div>
 <button disabled={steps>=100 || Math.abs(r.nextWeight)>1e6} onClick={()=>{setWeight(r.nextWeight);setSteps(steps+1);}}>Apply one gradient update</button>{" "}<button onClick={()=>{setWeight(0.5);setRate(0.1);setSteps(0);setTrained(null);}}>Reset training</button>
 <p>At reset, one update gives gradient −12, weight 1.7 and loss 0.36. Try rate 0.5 from reset: overshooting increases loss. Rate zero performs no learning. The display caps this single-example experiment at 100 updates and stops before the weight magnitude exceeds one million.</p>
 <h4>Run the supplied Part 27 program</h4><p>This separate run starts at w = 0.5 and executes 1,000 epochs over (1, 2), (2, 4), (3, 6), (4, 8), with a fixed rate of 0.01 and an update after each example. It uses the same arithmetic as the Python code.</p><button onClick={()=>setTrained(trainEpochs(0.5,1000))}>Run 1,000 training epochs</button>
 {trained&&<p role="status">4,000 updates. Learned weight: {trained.weight.toFixed(6)}. Prediction for 5: {trained.predictionFor5.toFixed(6)}. Final mean squared loss: {trained.meanLoss.toExponential(3)}.</p>}
 <p className="aca-footnote">This is a one-parameter linear regression example with an analytic gradient, no hidden layers, learned attention or backpropagation through a deep network. Lower training loss alone does not establish generalization or artistic judgment. Neither run persists trained parameters after leaving this page.</p></div>;
}

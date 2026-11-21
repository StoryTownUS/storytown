export type FactorScores = { neither:number; memory:number; brain:number; both:number };
export const initialFactorScores:FactorScores={neither:60,memory:68,brain:72,both:86};
export function factorialSummary(s:FactorScores){
  if(Object.values(s).some(v=>!Number.isFinite(v)||v<0||v>100))throw Error("Scores must be finite numbers from 0 to 100.");
  return {memoryWithoutBrain:s.memory-s.neither,memoryWithBrain:s.both-s.brain,brainWithoutMemory:s.brain-s.neither,brainWithMemory:s.both-s.memory,additive:s.memory+s.brain-s.neither,interaction:s.both-s.memory-s.brain+s.neither};
}
export type QualityCost={id:string;quality:number;cost:number};
export const initialQualityCosts:QualityCost[]=[{id:"A",quality:7,cost:0.02},{id:"B",quality:7.8,cost:0.05},{id:"C",quality:7.9,cost:0.25}];
export function qualityCostFrontier(rows:QualityCost[]){
  if(!rows.length||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!r.id.trim()||!Number.isFinite(r.quality)||r.quality<0||r.quality>10||!Number.isFinite(r.cost)||r.cost<0||r.cost>1))throw Error("Use unique IDs, quality 0–10 and cost $0–$1.");
  return rows.map(r=>({...r,dominatedBy:rows.filter(other=>other.id!==r.id&&other.quality>=r.quality&&other.cost<=r.cost&&(other.quality>r.quality||other.cost<r.cost)).map(x=>x.id)}));
}

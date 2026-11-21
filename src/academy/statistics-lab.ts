export type PairedRow = { id: string; baseline: number; memory: number };
export const statisticsRows: PairedRow[] = [
  [6,6.8], [7,7.5], [6.5,7], [7.5,8], [6,6.7],
  [7,7.8], [6.5,7.2], [7,7.6], [6,6.9], [7.5,8],
].map(([baseline,memory],i)=>({id:`scene_${i+1}`,baseline,memory}));
export function parsePairedRows(text: string): PairedRow[] {
  if(text.length>15000)throw Error("Use at most 15,000 characters.");
  const data:unknown=JSON.parse(text);
  if(!Array.isArray(data)||data.length<2||data.length>40)throw Error("Use 2–40 paired rows.");
  const ids=new Set<string>();
  return data.map((r:unknown)=>{
    if(!r||typeof r!=="object"||Array.isArray(r))throw Error("Each row must be an object.");
    const x=r as Record<string,unknown>;
    if(typeof x.id!=="string"||!x.id.trim()||x.id.length>80||ids.has(x.id))throw Error("Use unique, nonempty scene IDs of at most 80 characters.");
    ids.add(x.id);
    for(const k of ["baseline","memory"])if(typeof x[k]!=="number"||!Number.isFinite(x[k])||(x[k] as number)<0||(x[k] as number)>10)throw Error("Scores must be numeric values from 0 to 10.");
    return {id:x.id,baseline:x.baseline as number,memory:x.memory as number};
  });
}
export function summarizeDifferences(rows: PairedRow[]) {
  if(rows.length<2)throw Error("Sample SD requires at least two rows.");
  const differences=rows.map(r=>r.memory-r.baseline);
  const mean=differences.reduce((a,b)=>a+b,0)/differences.length;
  const sd=Math.sqrt(differences.reduce((a,d)=>a+(d-mean)**2,0)/(differences.length-1));
  return {n:rows.length,differences,mean,sd,se:sd/Math.sqrt(rows.length),dz:sd>1e-12?mean/sd:null};
}
// Explicit browser PRNG: reproducible teaching draws, not Python's random implementation.
export function seededDraw(seed:number) {
  if(!Number.isInteger(seed)||seed<0||seed>4294967295)throw Error("Seed must be an integer from 0 to 4294967295.");
  let state=seed>>>0;
  return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
}
export function bootstrapDifferences(rows: PairedRow[],seed:number) {
  const s=summarizeDifferences(rows),random=seededDraw(seed),means:number[]=[];
  let firstIds:string[]=[];
  for(let b=0;b<10000;b++) {
    let sum=0;
    const ids:string[]=[];
    for(let i=0;i<rows.length;i++){const index=Math.floor(random()*rows.length);sum+=s.differences[index];if(b===0)ids.push(rows[index].id);}
    if(b===0)firstIds=ids;
    means.push(sum/rows.length);
  }
  means.sort((a,b)=>a-b);
  return {seed,generator:"LCG32-1664525-1013904223-v1",resamples:10000,lower:means[250],upper:means[9749],firstIds,firstMean:firstIds.reduce((sum,id)=>sum+s.differences[rows.findIndex(r=>r.id===id)],0)/rows.length};
}
export function falsePositiveChance(tests:number) {
  if(!Number.isInteger(tests)||tests<1||tests>40)throw Error("Choose 1–40 tests.");
  return 1-0.95**tests;
}

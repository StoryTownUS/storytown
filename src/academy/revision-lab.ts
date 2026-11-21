export type Episode = {id:string;project:string;goal:string;choice:string;approved:boolean};
export const exampleEpisodes:Episode[] = [
  {id:"E1",project:"Drama_A",goal:"preserve_ambiguity",choice:"static_camera",approved:true},
  {id:"E2",project:"Drama_A",goal:"preserve_ambiguity",choice:"static_camera",approved:true},
  {id:"E3",project:"Thriller_B",goal:"create_unease",choice:"slow_push_in",approved:true},
];
export function parseEpisodes(text:string):Episode[]{
  if(text.length>12000)throw new Error("Keep the example below 12,000 characters.");
  const value:unknown=JSON.parse(text);
  if(!Array.isArray(value)||value.length>30)throw new Error("Use a JSON array of at most 30 episodes.");
  const ids=new Set<string>();
  return value.map((item:unknown)=>{
    if(!item||typeof item!=="object"||Array.isArray(item))throw new Error("Each episode must be an object.");
    const row=item as Record<string,unknown>;
    for(const key of ["id","project","goal","choice"]){
      if(typeof row[key]!=="string"||!row[key].trim()||(row[key] as string).length>100)throw new Error(`${key} must be a nonempty string of at most 100 characters.`);
    }
    if(typeof row.approved!=="boolean")throw new Error("approved must be true or false, not a string.");
    const id=row.id as string;if(ids.has(id))throw new Error(`Duplicate episode ID: ${id}`);ids.add(id);
    return {id,project:row.project as string,goal:row.goal as string,choice:row.choice as string,approved:row.approved};
  });
}
export function groupEpisodes(episodes:Episode[],approvedOnly=false){
  const groups=new Map<string,Episode[]>();
  for(const episode of episodes){
    if(approvedOnly&&!episode.approved)continue;
    const list=groups.get(episode.goal)||[];groups.set(episode.goal,[...list,episode]);
  }
  return [...groups].map(([goal,items])=>({goal,items}));
}
export type Scope = "all"|"project"|"goal";
export function scopeMatches(scope:Scope,context:{project:string;goal:string}){
  return scope==="all"|| (scope==="project"?context.project==="Drama_A":context.goal==="preserve_ambiguity");
}
export const revisionCases = [
  {id:"context",title:"Different film, different intention",project:"Thriller_B",goal:"create_unease",relation:"contextual difference",event:"E4: In Thriller_B, approve a slow push-in to make the audience uncomfortable about getting too close.",explanation:"Different project and dramatic goal. Preserve both decisions. This challenges the universal ban, but does not falsify every scoped hypothesis."},
  {id:"supersession",title:"Same scene, explicitly changed decision",project:"Drama_A",goal:"preserve_ambiguity",relation:"supersession",event:"E4: For the same Scene 12, the filmmaker explicitly replaces the approved static shot with a slow push-in ten minutes later.",explanation:"The authorized later decision supersedes the earlier scene instruction. Preserve the earlier record as history; this alone does not establish a new universal preference."},
  {id:"conflict",title:"Two incompatible current instructions",project:"Drama_A",goal:"preserve_ambiguity",relation:"genuine conflict",event:"E4: Two current approved records for the same scene, version and intention require opposite movements. No precedence or supersession is recorded.",explanation:"There is unresolved authority in the same scope. Ask which instruction governs before applying either; do not manufacture precedence or erase an observation."},
] as const;
export type HypothesisVersion={version:number;statement:string;scope:Scope;evidence:string[];status:"hypothesis"|"superseded hypothesis"};
export function initialHypothesis():HypothesisVersion[]{return [{version:1,statement:"Avoid camera movement.",scope:"all",evidence:["E1","E2"],status:"hypothesis"}];}
export function reviseHypothesis(history:HypothesisVersion[],caseId:string,scope:Scope="goal"):HypothesisVersion[]{
  if(caseId==="conflict")throw new Error("Resolve the conflicting current instructions first.");
  if(!revisionCases.some(c=>c.id===caseId))throw new Error("Unknown example case.");
  return [...history.map(v=>({...v,evidence:[...v.evidence],status:"superseded hypothesis" as const})),
    {version:(history.at(-1)?.version||0)+1,statement:"Camera movement should be considered by its dramatic function and current intention; earlier choices are scoped evidence, not universal bans.",scope,evidence:["E1","E2","E3","E4"],status:"hypothesis"}];
}

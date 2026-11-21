import {describe,expect,it} from "vitest";
import {parseEpisodes,exampleEpisodes,groupEpisodes,scopeMatches,initialHypothesis,reviseHypothesis} from "./revision-lab";
describe("revision teaching lab",()=>{
  it("groups by dramatic goal while preserving project and decision evidence",()=>{
    const grouped=groupEpisodes(exampleEpisodes);
    expect(grouped.map(g=>[g.goal,g.items.map(e=>e.id)])).toEqual([["preserve_ambiguity",["E1","E2"]],["create_unease",["E3"]]]);
    const moved=exampleEpisodes.map(e=>e.id==="E3"?{...e,goal:"preserve_ambiguity"}:e);
    expect(groupEpisodes(moved)).toHaveLength(1);expect(groupEpisodes(moved)[0].items[2].project).toBe("Thriller_B");
  });
  it("does not silently filter rejected records as though the supplied Python did",()=>{
    const records=exampleEpisodes.map(e=>({...e,approved:false}));expect(groupEpisodes(records)).toHaveLength(2);expect(groupEpisodes(records,true)).toEqual([]);
  });
  it("rejects malformed/duplicate IDs and groups unusual keys safely",()=>{
    expect(()=>parseEpisodes('{"not":"an array"}')).toThrow();
    expect(()=>parseEpisodes(JSON.stringify([exampleEpisodes[0],exampleEpisodes[0]]))).toThrow("Duplicate");
    expect(()=>parseEpisodes(JSON.stringify([{...exampleEpisodes[0],approved:"true"}]))).toThrow();
    expect(groupEpisodes([{...exampleEpisodes[0],goal:"__proto__"}])[0].goal).toBe("__proto__");
  });
  it("distinguishes scope matching from universal applicability",()=>{
    const context={project:"Thriller_B",goal:"create_unease"};expect(scopeMatches("all",context)).toBe(true);expect(scopeMatches("project",context)).toBe(false);expect(scopeMatches("goal",context)).toBe(false);
    expect(scopeMatches("goal",{...context,goal:"preserve_ambiguity"})).toBe(true);
  });
  it("appends a provisional version without mutating the original evidence",()=>{
    const first=initialHypothesis(),before=JSON.stringify(first),next=reviseHypothesis(first,"context");
    expect(JSON.stringify(first)).toBe(before);expect(next).toHaveLength(2);expect(next[0].evidence).toEqual(["E1","E2"]);expect(next[1].status).toBe("hypothesis");expect(next[1].scope).toBe("goal");expect(next[1].evidence).toContain("E4");
    expect(()=>reviseHypothesis(first,"conflict")).toThrow("Resolve");
  });
});

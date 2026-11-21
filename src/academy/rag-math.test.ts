import { describe, expect, it } from "vitest";
import { cosine, lexicalRetrieval, ragQueries } from "./rag-math";
describe("RAG teaching mechanisms",()=>{
  it("matches the supplied hand-assigned examples and handles zero vectors",()=>{
    expect(cosine([.9,.1],[.8,.2])).toBeCloseTo(.9909924304,8);
    expect(cosine([.9,.1],[.1,.9])).toBeCloseTo(.2195121951,8);
    expect(cosine([1,0],[-1,0])).toBe(-1);
    expect(cosine([0,0],[1,0])).toBeNull();
    expect(cosine([1,2],[2,4])).toBeCloseTo(1);
  });
  it("does not fabricate semantic matches for the supplied query or synonyms",()=>{
    for(const fit of [false,true]){
      expect(lexicalRetrieval(ragQueries[0],fit).every(r=>r.score===0)).toBe(true);
      expect(lexicalRetrieval("loneliness solitude",fit).every(r=>r.score===0)).toBe(true);
    }
  });
  it("ranks exact vocabulary and preserves stable identities across rank changes",()=>{
    expect(lexicalRetrieval(ragQueries[1])[0].id).toBe(0);
    expect(lexicalRetrieval(ragQueries[1])[0].score).toBeCloseTo(1);
    expect(lexicalRetrieval(ragQueries[2])[0].id).toBe(1);
    expect(lexicalRetrieval(ragQueries[0]).map(r=>r.id)).toEqual([0,1,2,3]);
  });
  it("matches sklearn's smoothed IDF fixture under both fit strategies",()=>{
    expect(lexicalRetrieval(ragQueries[2],false)[0].score).toBeCloseTo(.7745966692414834,10);
    expect(lexicalRetrieval(ragQueries[2],true)[0].score).toBeCloseTo(.7028676426932257,10);
  });
});

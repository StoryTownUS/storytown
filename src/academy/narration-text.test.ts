import { expect,it } from "vitest";
import { narrationText,splitNarration } from "./narration-text";
it("does not speak code or raw URLs and preserves prose",()=>{
  expect(narrationText("Before.\n```python\nsecret_code()\n```\nAfter. https://example.com")).toContain("Before.");
  const text=narrationText("Before.\n```python\nx()\n```\nAfter.");
  expect(text).toContain("After.");expect(text).not.toContain("x()");
});
it("chunks the full prose without truncation, including very long tokens",()=>{
  const text=Array.from({length:500},(_,i)=>`Sentence ${i}.`).join(" ");
  const chunks=splitNarration(text,350);
  expect(chunks.every(c=>c.length<=350)).toBe(true);
  expect(chunks.join(" ")).toBe(text);
  expect(splitNarration("x".repeat(1001),350).join("")).toHaveLength(1001);
});

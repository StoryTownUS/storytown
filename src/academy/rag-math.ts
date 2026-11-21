/** Small exact lexical baseline, not a learned semantic embedding model. */
export const ragMemories = [
  "Use static compositions to emphasize isolation.",
  "Handheld movement creates documentary immediacy.",
  "Avoid close-ups when the environment matters.",
  "Use camera instability to express psychological collapse.",
];
export const ragQueries = [
  "How should I shoot a character who feels isolated in a large room?",
  "Use static compositions to emphasize isolation.",
  "Handheld documentary immediacy",
  "loneliness solitude",
];
export function cosine(a: number[], b: number[]): number | null {
  const na = Math.hypot(...a), nb = Math.hypot(...b);
  if (!na || !nb || a.length !== b.length) return null;
  return Math.max(-1, Math.min(1, a.reduce((sum, x, i) => sum + x * b[i], 0) / (na * nb)));
}
export function tokens(text: string): string[] { return text.toLowerCase().match(/\b[a-z0-9_]{2,}\b/g) || []; }
export function lexicalRetrieval(query: string, fitQuery = false) {
  const docs = fitQuery ? [...ragMemories, query] : ragMemories;
  const vocabulary = [...new Set(docs.flatMap(tokens))].sort();
  const idf = vocabulary.map(term => Math.log((1 + docs.length) / (1 + docs.filter(d => tokens(d).includes(term)).length)) + 1);
  function vector(text: string) {
    const words = tokens(text);
    const values = vocabulary.map((term, i) => words.filter(w => w === term).length * idf[i]);
    const norm = Math.hypot(...values);
    return values.map(v => norm ? v / norm : 0);
  }
  const q = vector(query);
  return ragMemories.map((text, id) => ({ id, text, score: cosine(q, vector(text)) ?? 0,
    shared: [...new Set(tokens(text).filter(t => tokens(query).includes(t)))] }))
    .sort((a, b) => b.score - a.score || a.id - b.id);
}

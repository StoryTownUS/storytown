/* shot-agrees-words — the short list of lines said (no stores here: the AD's executor reads it on every tool). */
let count = 0;
const KEEP = 50;
const news: { n: number; words: string }[] = [];
/** Where the list is now; newsSince(mark) = what was said after it. */
export const newsMark = (): number => count;
export const newsSince = (mark: number): string[] => [...new Set(news.filter((x) => x.n > mark).map((x) => x.words))];
export function sayNews(lines: readonly string[]): void {
    for (const words of lines) news.push({ n: ++count, words });
    news.splice(0, Math.max(0, news.length - KEEP));
}

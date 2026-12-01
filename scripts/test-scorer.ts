/**
 * Unit test of the full-track candidate scorer (src/lib/yt-jobs.ts).
 * Run: bun scripts/test-scorer.ts
 */
import { scoreCandidateList } from "../src/lib/yt-jobs";

interface Cand {
  url: string;
  duration: number;
  title: string;
  score: number;
}

const OPTS = { exp: 200, artist: "Rick Astley", title: "Never Gonna Give You Up", minDur: 150, maxDur: 280 };

const list: Cand[] = [
  { url: "u-correct", duration: 213, title: "Rick Astley - Never Gonna Give You Up (Official Video)", score: 0 },
  { url: "u-remix", duration: 205, title: "Never Gonna Give You Up (Extended Remix)", score: 0 },
  { url: "u-cover", duration: 198, title: "Never Gonna Give You Up cover by RandomBand", score: 0 },
  { url: "u-spedup", duration: 170, title: "Never Gonna Give You Up (sped up)", score: 0 },
  { url: "u-mix", duration: 210, title: "Rick Astley Best Hits Mix 2025", score: 0 },
  { url: "u-live", duration: 240, title: "Never Gonna Give You Up (Live at Wembley)", score: 0 },
];

const ranked = scoreCandidateList(list, OPTS);
const winner = ranked.sort((a, b) => a.score - b.score)[0];

console.log("ranked:", ranked.map((c) => `${c.url} = ${c.score}`).join(" | "));
console.log("WINNER:", winner.url);

const failures: string[] = [];
if (winner.url !== "u-correct") failures.push(`победил ${winner.url}, ожидался u-correct`);
if (ranked.find((c) => c.url === "u-mix")!.score < 40) failures.push("микс не оштрафован за нулевое пересечение");
if (ranked.find((c) => c.url === "u-remix")!.score < 30) failures.push("remix не оштрафован");
if (ranked.find((c) => c.url === "u-cover")!.score < 30) failures.push("cover не оштрафован");
if (ranked.find((c) => c.url === "u-spedup")!.score < 30) failures.push("sped up не оштрафован");
if (ranked.find((c) => c.url === "u-live")!.score < 30) failures.push("live не оштрафован");

// без ожидаемой длительности (exp=0): правильный трек всё равно должен выигрывать
const noExp = scoreCandidateList(list, { ...OPTS, exp: 0 });
if (noExp.sort((a, b) => a.score - b.score)[0].url !== "u-correct") {
  failures.push("при exp=0 победил не правильный трек");
}

// окно длительности отсекает короткие клипы
const windowed = scoreCandidateList(
  [...list, { url: "u-snippet", duration: 45, title: "Rick Astley - Never Gonna Give You Up", score: 0 }],
  OPTS
);
if (windowed.some((c) => c.url === "u-snippet")) failures.push("45-сек фрагмент прошёл окно");

if (failures.length) {
  console.error("ПРОВАЛЕНО:\n- " + failures.join("\n- "));
  process.exit(1);
}
console.log("✓ скоринг: побеждает только настоящий трек");

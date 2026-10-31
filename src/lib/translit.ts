/**
 * Cyrillic → Latin transliteration (RU + UA alphabets), used to query
 * lyrics providers that key their database by Latin spellings
 * (lyrics.ovh stores «Зиверт» as «Zivert», «Жизнь» may be «Life»/«Zhizn'»).
 * Simple BGN/PCGN-ish scheme; good enough for catalog lookups.
 */
const MAP: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh",
  з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
  і: "i", ї: "yi", є: "ye", ґ: "g",
};

export function translit(input: string): string {
  let out = "";
  for (const ch of input.toLowerCase()) {
    out += ch in MAP ? MAP[ch] : ch;
  }
  // capitalize first letter of each word like the original
  return out
    .split(" ")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export function hasCyrillic(s: string): boolean {
  return /[а-яёА-ЯЁіїєґІЇЄҐ]/.test(s);
}

/** Normalized similarity 0..1 for catalog matching (cheap bigram overlap). */
export function similarity(a: string, b: string): number {
  const norm = (s: string) =>
    s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").replace(/ё/g, "е");
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const bigrams = (s: string) => {
    const set = new Set<string>();
    for (let i = 0; i < s.length - 1; i += 1) set.add(s.slice(i, i + 2));
    return set;
  };
  const bx = bigrams(x);
  const by = bigrams(y);
  let inter = 0;
  for (const g of bx) if (by.has(g)) inter += 1;
  return (2 * inter) / (bx.size + by.size);
}

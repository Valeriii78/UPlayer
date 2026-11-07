#!/usr/bin/env node
/**
 * Inserts the new i18n keys (home greeting, continue/recent, streak,
 * «Другие версии») into ALL 20 language dicts. Anchor: the
 * `lang_auto_telegram:` line that ends every dict block. Idempotent.
 */
import { readFileSync, writeFileSync } from "node:fs";

const KEYS = [
  "home_greeting_morning",
  "home_greeting_day",
  "home_greeting_evening",
  "home_greeting_night",
  "home_continue",
  "home_recent",
  "home_streak",
  "act_versions",
  "act_versions_desc",
  "versions_loading",
  "versions_none",
];

const T = {
  ru: ["Доброе утро", "Добрый день", "Добрый вечер", "Доброй ночи",
    "Продолжить слушать", "Недавнее", "Серия · {n} дн.",
    "Другие версии", "Эту же песню в других исполнениях",
    "Ищем версии…", "Других версий не нашлось"],
  en: ["Good morning", "Good afternoon", "Good evening", "Good night",
    "Continue listening", "Recent", "Streak · {n} d.",
    "Other versions", "The same song in other performances",
    "Looking for versions…", "No other versions found"],
  az: ["Günaydın", "Günortanız xeyir", "Axşamınız xeyir", "Geceniz xeyir",
    "Dinləməyə davam et", "Son dinlənilənlər", "Seriya · {n} gün",
    "Digər versiyalar", "Eyni mahnının digər ifaları",
    "Versiyalar axtarılır…", "Başqa versiya tapılmadı"],
  uk: ["Доброго ранку", "Добрий день", "Добрий вечір", "Доброї ночі",
    "Продовжити слухати", "Недавні", "Серія · {n} дн.",
    "Інші версії", "Ця ж пісня в інших виконаннях",
    "Шукаємо версії…", "Інших версій не знайдено"],
  de: ["Guten Morgen", "Guten Tag", "Guten Abend", "Gute Nacht",
    "Weiterhören", "Neueste", "Serie · {n} T.",
    "Andere Versionen", "Dasselbe Lied in anderen Aufnahmen",
    "Versionen werden gesucht…", "Keine anderen Versionen gefunden"],
  fr: ["Bonjour", "Bon après-midi", "Bonsoir", "Bonne nuit",
    "Reprendre l'écoute", "Récents", "Série · {n} j",
    "Autres versions", "La même chanson dans d'autres interprétations",
    "Recherche des versions…", "Aucune autre version trouvée"],
  es: ["Buenos días", "Buenas tardes", "Buenas noches", "Buenas noches",
    "Seguir escuchando", "Recientes", "Racha · {n} d",
    "Otras versiones", "La misma canción en otras interpretaciones",
    "Buscando versiones…", "No se encontraron otras versiones"],
  it: ["Buongiorno", "Buon pomeriggio", "Buonasera", "Buonanotte",
    "Continua ad ascoltare", "Recenti", "Serie · {n} g",
    "Altre versioni", "Lo stesso brano in altre interpretazioni",
    "Ricerca delle versioni…", "Nessun'altra versione trovata"],
  tr: ["Günaydın", "İyi günler", "İyi akşamlar", "İyi geceler",
    "Dinlemeye devam et", "Son çalınanlar", "Seri · {n} g",
    "Diğer versiyonlar", "Aynı şarkının başka yorumları",
    "Versiyonlar aranıyor…", "Başka versiyon bulunamadı"],
  pt: ["Bom dia", "Boa tarde", "Boa noite", "Boa noite",
    "Continuar a ouvir", "Recentes", "Sequência · {n} d",
    "Outras versões", "A mesma canção em outras interpretações",
    "À procura de versões…", "Nenhuma outra versão encontrada"],
  pl: ["Dzień dobry", "Dzień dobry", "Dobry wieczór", "Dobranoc",
    "Słuchaj dalej", "Ostatnio", "Seria · {n} dni",
    "Inne wersje", "Ten sam utwór w innych wykonaniach",
    "Szukam wersji…", "Nie znaleziono innych wersji"],
  id: ["Selamat pagi", "Selamat siang", "Selamat sore", "Selamat malam",
    "Lanjut mendengarkan", "Terakhir diputar", "Beruntun · {n} hr",
    "Versi lain", "Lagu yang sama dalam versi lain",
    "Mencari versi…", "Tidak ada versi lain"],
  nl: ["Goedemorgen", "Goedemiddag", "Goedenavond", "Goedenacht",
    "Verder luisteren", "Onlangs", "Reeks · {n} d",
    "Andere versies", "Hetzelfde nummer in andere uitvoeringen",
    "Versies zoeken…", "Geen andere versies gevonden"],
  ar: ["صباح الخير", "طاب يومك", "مساء الخير", "تصبح على خير",
    "متابعة الاستماع", "الأحدث", "سلسلة · {n} أيام",
    "نسخ أخرى", "نفس الأغنية بأسلوب آخر",
    "البحث عن نسخ…", "لا توجد نسخ أخرى"],
  fa: ["صبح بخیر", "ظهر بخیر", "عصر بخیر", "شب بخیر",
    "ادامه پخش", "اخیر", "زنجیره · {n} روز",
    "نسخه‌های دیگر", "همان آهنگ با اجرای دیگران",
    "جستجوی نسخه‌ها…", "نسخه دیگری یافت نشد"],
  ja: ["おはようございます", "こんにちは", "こんばんは", "おやすみなさい",
    "聴き続ける", "最近の再生", "連続 {n} 日",
    "他のバージョン", "同じ曲の別の演奏",
    "バージョンを検索中…", "他のバージョンは見つかりません"],
  ko: ["좋은 아침이에요", "좋은 오후예요", "좋은 저녁이에요", "안녕히 자세요",
    "이어 듣기", "최근 재생", "연속 {n}일",
    "다른 버전", "같은 노래의 다른 연주",
    "버전 검색 중…", "다른 버전이 없습니다"],
  hi: ["सुप्रभात", "नमस्कार", "शुभ संध्या", "शुभ रात्रि",
    "सुनना जारी रखें", "हाल के गाने", "स्ट्रीक · {n} दिन",
    "अन्य संस्करण", "वही गीत दूसरे अंदाज़ में",
    "संस्करण खोजे जा रहे हैं…", "कोई अन्य संस्करण नहीं मिला"],
  zh: ["早上好", "下午好", "晚上好", "夜深了",
    "继续收听", "最近播放", "连续 · {n} 天",
    "其他版本", "同一首歌的其他演绎",
    "正在搜索版本…", "没有找到其他版本"],
};

const FILES = [
  ["src/lib/i18n.ts", ["ru", "en", "az"]],
  ["src/lib/i18n-langs.ts", ["uk", "de", "fr", "es", "it", "tr"]],
  ["src/lib/i18n-langs-more.ts", ["pt", "pl", "id", "nl", "ar", "fa", "ja", "ko", "hi", "zh"]],
];

for (const [path, langs] of FILES) {
  let text = readFileSync(path, "utf8");
  let changed = 0;
  for (const lang of langs) {
    const table = T[lang];
    if (!table) throw new Error(`no table for ${lang}`);
    // locate this lang's dict block (up to the next dict / end of file)
    const decl =
      text.indexOf(`const ${lang}: Record<string, string> = {`) >= 0
        ? text.indexOf(`const ${lang}: Record<string, string> = {`)
        : text.indexOf(`export const ${lang}: Record<string, string> = {`);
    const blockStart = decl;
    if (blockStart < 0) throw new Error(`${path}: dict ${lang} not found`);
    const nextExport = text.indexOf("export const", blockStart + 10);
    const blockEnd = nextExport < 0 ? text.length : nextExport;
    const block = text.slice(blockStart, blockEnd);
    if (block.includes("home_greeting_morning")) continue; // already inserted
    const anchor = block.indexOf("lang_auto_telegram:");
    if (anchor < 0) throw new Error(`${path}: anchor for ${lang} not found`);
    const anchorAbs = blockStart + anchor;
    const lineEnd = text.indexOf("\n", anchorAbs);
    const lines = KEYS.map((k, i) => `  ${k}: ${JSON.stringify(table[i])},`).join("\n");
    text = text.slice(0, lineEnd + 1) + lines + "\n" + text.slice(lineEnd + 1);
    changed += 1;
  }
  writeFileSync(path, text);
  console.log(`${path}: ${changed} dict(s) updated`);
}
console.log("done");

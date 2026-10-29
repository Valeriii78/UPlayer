const CID = "ZeISTkUY1Q4so1FsHJKZaJo898iWk0d3";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function jfetch(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(12000),
      });
      const text = await res.text();
      console.log("  [debug]", res.status, "len:", text.length, url.slice(0, 80));
      if (!text || res.status !== 200) {
        await sleep(800);
        continue;
      }
      return JSON.parse(text);
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(800);
    }
  }
  throw new Error("empty responses");
}

(async () => {
  const search = await jfetch(
    "https://api-v2.soundcloud.com/search/tracks?q=house%20music&limit=30&client_id=" + CID
  );
  let prog = 0, hlsOnly = 0, none = 0, sampleProg = null, sampleHls = null;
  for (const t of search.collection) {
    const trs = (t.media && t.media.transcodings) || [];
    const p = trs.find(
      (x) => x.format.protocol === "progressive" && (x.format.mime_type || "").includes("mpeg")
    );
    if (p) {
      prog++;
      if (!sampleProg) sampleProg = { id: t.id, title: t.title, url: p.url };
    } else if (trs.some((x) => x.format.protocol === "hls")) {
      hlsOnly++;
      if (!sampleHls) sampleHls = { id: t.id, title: t.title, tr: trs.find((x) => x.format.protocol === "hls") };
    } else none++;
  }
  console.log("of", search.collection.length, ": progressive =", prog, ", hls-only =", hlsOnly, ", none =", none);

  if (sampleProg) {
    console.log("sample progressive:", sampleProg.title);
    const sj = await jfetch(sampleProg.url + "&client_id=" + CID);
    console.log("stream:", (sj.url || "").slice(0, 100));
    const h = await fetch(sj.url, { method: "HEAD" });
    console.log("HEAD:", h.status, h.headers.get("content-type"), "| CORS:", h.headers.get("access-control-allow-origin"));
  }

  if (sampleHls) {
    console.log("sample hls:", sampleHls.title);
    const sj = await jfetch(sampleHls.tr.url + "?client_id=" + CID);
    console.log("playlist:", (sj.url || "").slice(0, 110));
    const pr = await fetch(sj.url, { method: "HEAD" });
    console.log("playlist HEAD:", pr.status, pr.headers.get("content-type"), "| CORS:", pr.headers.get("access-control-allow-origin"));
  }
})().catch((e) => {
  console.error("FAIL:", String(e).slice(0, 300));
  process.exit(1);
});

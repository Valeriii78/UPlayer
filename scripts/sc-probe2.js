const CID = "ZeISTkUY1Q4so1FsHJKZaJo898iWk0d3";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function jfetch(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      const text = await res.text();
      console.log("  [debug]", res.status, "len:", text.length, url.slice(0, 95));
      if (res.status !== 200 || !text) {
        await sleep(600);
        continue;
      }
      return JSON.parse(text);
    } catch (e) {
      if (i === 2) throw e;
      await sleep(600);
    }
  }
  throw new Error("empty responses");
}

(async () => {
  const search = await jfetch(
    "https://api-v2.soundcloud.com/search/tracks?q=house%20music&limit=10&client_id=" + CID
  );
  const t = search.collection.find((x) => (x.media?.transcodings || []).some((y) => y.format.protocol === "hls"));
  if (!t) { console.log("no hls track"); return; }

  console.log("track:", t.title);
  console.log("track_authorization:", (t.track_authorization || "NONE").slice(0, 40));
  const hls = t.media.transcodings.find((y) => y.format.protocol === "hls");
  const base = hls.url;

  // try WITHOUT track_authorization
  await jfetch(base + "?client_id=" + CID).catch((e) => console.log("  without authz FAIL:", e.message));

  // try WITH track_authorization
  const sj = await jfetch(base + "?client_id=" + CID + "&track_authorization=" + encodeURIComponent(t.track_authorization || ""));
  console.log("playlist:", (sj.url || "").slice(0, 120));
  const pr = await fetch(sj.url, { method: "HEAD" });
  console.log("playlist HEAD:", pr.status, pr.headers.get("content-type"), "| CORS:", pr.headers.get("access-control-allow-origin"));

  if (pr.ok) {
    const pl = await (await fetch(sj.url)).text();
    const lines = pl.split("\n").filter(Boolean);
    console.log("playlist lines:", lines.length);
    console.log("first entries:", lines.slice(0, 6).join(" | ").slice(0, 300));
    const seg = lines.find((l) => !l.startsWith("#"));
    if (seg) {
      const sh = await fetch(seg, { method: "HEAD" });
      console.log("segment HEAD:", sh.status, sh.headers.get("content-type"), "| CORS:", sh.headers.get("access-control-allow-origin"));
    }
  }
})().catch((e) => {
  console.error("FAIL:", String(e).slice(0, 300));
  process.exit(1);
});

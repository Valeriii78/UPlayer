const CID = "ZeISTkUY1Q4so1FsHJKZaJo898iWk0d3";

(async () => {
  const res = await fetch(
    "https://api-v2.soundcloud.com/search/tracks?q=house%20music&limit=10&client_id=" + CID
  );
  const search = await res.json();
  const t = search.collection.find((x) => (x.media?.transcodings || []).some((y) => y.format.protocol === "hls"));
  const hls = t.media.transcodings.find((y) => y.format.protocol === "hls");

  const r = await fetch(hls.url + "?client_id=" + CID + "&track_authorization=" + encodeURIComponent(t.track_authorization || ""));
  const sj = await r.json();
  const playlistUrl = sj.url;
  console.log("playlist:", playlistUrl.slice(0, 110));

  // GET with Origin to see CORS
  const pr = await fetch(playlistUrl, { headers: { Origin: "https://example.com" } });
  console.log("playlist GET:", pr.status, pr.headers.get("content-type"));
  console.log("playlist CORS:", pr.headers.get("access-control-allow-origin"));

  const text = await pr.text();
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  console.log("--- playlist head ---");
  console.log(lines.slice(0, 8).join("\n"));
  const seg = lines.find((l) => !l.startsWith("#"));
  if (seg) {
    const segUrl = new URL(seg, playlistUrl).toString();
    const sh = await fetch(segUrl, { method: "GET", headers: { Origin: "https://example.com", Range: "bytes=0-2047" } });
    console.log("segment GET(range):", sh.status, sh.headers.get("content-type"));
    console.log("segment CORS:", sh.headers.get("access-control-allow-origin"));
  }
})().catch((e) => {
  console.error("FAIL:", String(e).slice(0, 400));
  process.exit(1);
});

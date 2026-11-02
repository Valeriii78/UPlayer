// Simulate the client-side merged search across all sources via localhost:3000
const base = "http://localhost:3000";
const q = process.argv[2] ?? "imagine dragons";

async function get(path) {
  try {
    const res = await fetch(base + path, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch (e) {
    return { error: String(e) };
  }
}

const jobs = [
  ["audius", "/api/audius/v1/tracks/search?query=" + encodeURIComponent(q) + "&limit=30"],
  ["soundcloud", "/api/soundcloud/search?q=" + encodeURIComponent(q) + "&limit=25"],
  ["archive", "/api/archive/search?q=" + encodeURIComponent(q) + "&limit=12"],
  ["jamendo", "/api/jamendo/search?q=" + encodeURIComponent(q) + "&limit=20"],
  ["deezer", "/api/deezer/search?q=" + encodeURIComponent(q) + "&limit=25"],
  ["youtube", "/api/youtube/search?q=" + encodeURIComponent(q) + "&limit=25"],
];

const out = {};
for (const [name, path] of jobs) {
  const json = await get(path);
  if (json.error) out[name] = "ERR " + json.error;
  else if (json.data) out[name] = (json.data ?? []).length + " items";
  else if (json.results) out[name] = (json.results ?? []).length + " items";
  else if (json.docs) out[name] = (json.docs ?? []).length + " docs";
  else out[name] = Object.keys(json).join(",");
}
console.log(JSON.stringify(out, null, 1));

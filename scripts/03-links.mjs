// Step 3: turn each recording into a direct Amazon Music album link.
// Barcode -> Apple's catalog (exact match), else Apple search by title.
// The site sends each album's Amazon button through album.link/<Apple URL>, whose public page lists the exact Amazon Music album.
// (Odesli's public API was retired on 2026-07-31; the ODESLI_API_KEY path below only runs for allowlisted partners.)
// Results are stored in the recording file as rec.link = {apple, amazon, spotify, checked, how}.
import path from "node:path";
import { getJSON } from "./lib/http.mjs";
import { SRC, readJSON, writeJSON, listJSON, norm, daysAgo, opts, log } from "./lib/util.mjs";

const RECS = path.join(SRC, "recordings");
const KEY = process.env.ODESLI_API_KEY || "";
const OVR = readJSON(path.join(SRC, "overrides.json"), {});

function similarity(a, b) {
  const A = new Set(norm(a).split(" ")), B = new Set(norm(b).split(" "));
  const inter = [...A].filter(x => B.has(x)).length;
  return inter / Math.max(1, Math.min(A.size, B.size));
}

async function appleAlbum(rec) {
  for (const upc of rec.barcodes || []) {
    const j = await getJSON(`https://itunes.apple.com/lookup?upc=${upc}&entity=album&country=US`);
    const hit = j?.results?.find(r => r.wrapperType === "collection");
    if (hit) return { url: hit.collectionViewUrl, how: "barcode" };
  }
  const term = rec.title.replace(/[()[\]]/g, " ");
  const j = await getJSON(`https://itunes.apple.com/search?${new URLSearchParams({ term, entity: "album", media: "music", country: "US", limit: "15" })}`);
  const year = +(rec.date || "").slice(0, 4);
  let best = null, bestScore = 0;
  for (const r of j?.results || []) {
    let s = similarity(rec.title, r.collectionName);
    const ry = +(r.releaseDate || "").slice(0, 4);
    if (year && ry && Math.abs(ry - year) > 1) s -= 0.15; // reissues are fine, but prefer the right era
    if (/karaoke|instrumental|tribute/i.test(r.collectionName)) s -= 1;
    if (s > bestScore) { bestScore = s; best = r; }
  }
  if (best && bestScore >= 0.8) return { url: best.collectionViewUrl, how: "title" };
  return null;
}

async function odesli(url) {
  if (!KEY) return null;
  const j = await getJSON(`https://api.song.link/v1-alpha.1/links?${new URLSearchParams({ url, userCountry: "US", key: KEY })}`);
  if (!j || j.__error) return null;
  const p = j.linksByPlatform || {};
  return { amazon: p.amazonMusic?.url || null, spotify: p.spotify?.url || null, apple: p.appleMusic?.url || url };
}

export async function run(o = opts()) {
  const files = listJSON(RECS);
  const recs = files.map(f => [f, readJSON(f)]).filter(([, r]) => r);
  // Never-checked first, then misses older than 30 days; newest albums first within each group.
  const todo = recs.filter(([, r]) => {
    if (OVR.amazon?.[r.id]) return r.link?.amazon !== OVR.amazon[r.id];
    if (!r.link) return true;
    if (!r.link.amazon && daysAgo(r.link.checked) > 30) return true;
    if (r.link.apple && !r.link.amazon && KEY && r.link.how !== "odesli-tried") return true;
    return false;
  }).sort(([, a], [, b]) => (a.link ? 1 : 0) - (b.link ? 1 : 0) || String(b.date).localeCompare(String(a.date)))
    .slice(0, o.limit);
  log(`links · ${todo.length} recordings to look up${KEY ? "" : " (Amazon buttons go through album.link)"}`);

  let found = 0, n = 0;
  for (const [f, rec] of todo) {
    if (o.timeUp()) break;
    n++;
    if (OVR.amazon?.[rec.id]) { rec.link = { ...(rec.link || {}), amazon: OVR.amazon[rec.id], how: "manual", checked: new Date().toISOString() }; writeJSON(f, rec); found++; continue; }
    // MusicBrainz sometimes already knows the streaming links.
    const known = { amazon: rec.urls?.find(u => /music\.amazon\./.test(u)) || null, apple: rec.urls?.find(u => /music\.apple\.com|itunes\.apple\.com/.test(u)) || null };
    let apple = known.apple ? { url: known.apple, how: "musicbrainz" } : (rec.link?.apple ? { url: rec.link.apple, how: rec.link.how } : await appleAlbum(rec));
    let out = { apple: apple?.url || null, amazon: known.amazon, spotify: rec.urls?.find(u => /spotify/.test(u)) || null, how: apple?.how || null };
    if (!out.amazon && (apple?.url || out.spotify)) {
      const od = await odesli(apple?.url || out.spotify);
      if (od) out = { ...out, ...od, apple: out.apple || od.apple, spotify: out.spotify || od.spotify };
      else if (KEY) out.how = "odesli-tried";
    }
    rec.link = { ...out, checked: new Date().toISOString() };
    if (rec.link.amazon) found++;
    writeJSON(f, rec);
    if (n % 25 === 0) log(`links ${n}/${todo.length} · amazon found ${found}`);
  }
  log(`links done · checked ${n} · amazon ${found}`);
  return { checked: n, found };
}

if (import.meta.url === `file://${process.argv[1]}`) run().then(r => log("done", r));

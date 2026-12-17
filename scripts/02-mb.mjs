// Step 2: find every cast recording of each show on MusicBrainz and read who is credited on it.
// Output: data-src/mb-search/<show>.json (which albums belong to a show)
//         data-src/recordings/<release-group id>.json (album details and credited performers)
import path from "node:path";
import { getJSON } from "./lib/http.mjs";
import { SRC, readJSON, writeJSON, listJSON, norm, uniq, daysAgo, opts, log } from "./lib/util.mjs";

const MB = "https://musicbrainz.org/ws/2";
const SEARCH = path.join(SRC, "mb-search");
const RECS = path.join(SRC, "recordings");
const OVR = readJSON(path.join(SRC, "overrides.json"), {});

const CASTY = /\b(cast|broadway|west end|london|revival|musical|concept|studio|motion picture|soundtrack|original|recording|tour|ensemble|concert|anniversary|selections|highlights|film)\b/i;
const NOT_CAST = /\b(karaoke|instrumental|tribute|piano|lullab|for kids|jazz versions?|cover(s|ed)? by|backing tracks?|minus one|sing[- ]along|in the style of|remix)\b/i;
const esc = s => s.replace(/([+\-!(){}[\]^"~*?:\\/]|&&|\|\|)/g, "\\$1");

/** Does a release group title belong to this show title? */
const loose = s => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[‘’`]/g, "'").replace(/[“”]/g, '"').replace(/&/g, " and ")
  .replace(/[\s:;,.\-–—()\[\]/"'*]+/g, " ").trim().replace(/^the /, "");

export function titleMatches(rgTitle, showTitles) {
  const raw = loose(rgTitle);
  // The album title must begin with the show title exactly (symbols and scripts included),
  // and the next character must not continue a word ("13人…", "Company Flow").
  if (!showTitles.some(s => { const n = loose(s); return n && raw.startsWith(n) && !/^[\p{L}\p{N}]/u.test(raw.slice(n.length)); })) return false;
  const t = norm(rgTitle).replace(/^the /, "");
  return showTitles.some(s => {
    const n = norm(s).replace(/^the /, "");
    if (!n) return false;
    if (t === n) return true;
    if (!t.startsWith(n + " ")) return false;
    // What follows the show title must describe a recording, not continue a different title ("Company Flow").
    const rest = t.slice(n.length + 1);
    return /^(original|the musical|a musical|musical|new|cast|broadway|off broadway|london|west end|uk|us|national|world|first|complete|studio|concept|revival|live|in concert|concert|selections|highlights|songs|music|soundtrack|motion picture|film|the movie|movie|from|deluxe|expanded|anniversary|\d{2,4}|\d+(st|nd|rd|th)|german|japanese|korean|vienna|wien|australian|canadian|recording)\b/.test(rest);
  });
}

/** Decide whether a search hit is a recording of the show. */
export function isCastRecording(rg, showTitles, creators) {
  if (!titleMatches(rg.title, showTitles)) return false;
  const artist = (rg["artist-credit"] || []).map(a => a.name).join(" ");
  const hay = `${rg.title} ${artist} ${rg.disambiguation || ""}`;
  if (NOT_CAST.test(hay)) return false;
  const secondary = rg["secondary-types"] || [];
  if (rg["primary-type"] === "Single") return false;
  const creatorHit = creators.some(c => norm(artist).includes(norm(c)));
  if (CASTY.test(hay)) return true;
  if (secondary.includes("Soundtrack") && (creatorHit || /cast/i.test(artist))) return true;
  if (creatorHit && (secondary.length === 0 || secondary.includes("Soundtrack") || secondary.includes("Live"))) return true;
  return false;
}

/** Second check once year and kind are known: drops same-name albums that predate the show or are unrelated films. */
export function keepRecording(rec, show) {
  const creators = [...(show.music || []), ...(show.lyrics || [])].map(p => norm(p.name || p)).filter(Boolean);
  const artist = norm(rec.artist || "");
  const creatorHit = creators.some(c => artist.includes(c));
  const title = String(rec.title || "");
  const castSignal = /cast|company|ensemble|broadway|west end|london|revival|musical|studio|concept|workshop|demo/i.test(`${title} ${rec.artist || ""}`);
  const year = +(String(rec.date || rec.year || "")).slice(0, 4);
  if (show.year && year && year < show.year - 2 && !creatorHit && !/concept|demo|workshop/i.test(title)) return false;
  if (rec.kind === "Film / TV" && !creatorHit && !castSignal) return false;
  return true;
}

/** A short label for the kind of recording, from its title and artist. */
export function kindOf(title, artist = "") {
  const s = `${title} ${artist}`.toLowerCase();
  if (/motion picture|film|movie|from the (netflix|amazon|hbo|disney|apple)|television|tv (cast|soundtrack)|series soundtrack|live!? in hd|nbc|abc|fox live/.test(s)) return "Film / TV";
  if (/studio cast/.test(s)) return "Studio cast";
  if (/concept/.test(s)) return "Concept album";
  if (/tour/.test(s)) return "Tour";
  if (/concert|live (at|from|in|on)|anniversary|in concert/.test(s)) return "Concert / live";
  if (/off[- ]broadway/.test(s)) return "Off-Broadway";
  if (/broadway/.test(s) && /revival|new broadway|\b(19|20)\d\d broadway/.test(s)) return "Broadway revival";
  if (/broadway/.test(s)) return "Broadway";
  if (/london|west end|uk cast|british/.test(s)) return "London / West End";
  if (/(german|japanese|korean|dutch|spanish|mexican|french|italian|swedish|danish|norwegian|polish|hungarian|vienna|wien|hamburg|tokyo|australian|canadian|israeli|czech|finnish|portuguese|brazil)/.test(s)) return "International";
  if (/revival/.test(s)) return "Revival";
  if (/\b(19|20)\d\d [a-z' .-]+ cast\b/.test(s) || /\b(paris|duisburg|rotterdam|amsterdam|stockholm|madrid|mexico|seoul|tokyo|berlin|stuttgart|oslo|copenhagen|helsinki|budapest|prague|warsaw|sydney|melbourne|toronto)\b/.test(s)) return "International";
  return "Other";
}

async function searchShow(show) {
  const titles = uniq([show.title, show.wiki.replace(/\s*\(.*\)$/, "")]);
  const creators = uniq([...show.music, ...show.lyrics].map(p => p.name));
  const hits = new Map();
  for (const t of titles) {
    const qs = [
      `releasegroup:"${esc(t)}" AND secondarytype:soundtrack`,
      `releasegroup:"${esc(t)}" AND releasegroup:(cast OR broadway OR london OR revival OR recording OR musical OR concept OR studio OR original OR tour)`,
      `releasegroup:"${esc(t)}" AND artist:(cast OR broadway OR london OR company OR ensemble OR revival OR studio OR original)`,
      `releasegroup:"${esc(t)}" AND comment:(cast OR broadway OR london OR revival OR studio OR concept OR tour OR film)`,
      ...creators.slice(0, 2).map(c => `releasegroup:"${esc(t)}" AND artist:"${esc(c)}"`),
    ];
    for (const q of qs) {
      for (let offset = 0; offset < 300; offset += 100) {
        const j = await getJSON(`${MB}/release-group?query=${encodeURIComponent(q)}&limit=100&offset=${offset}&fmt=json`);
        if (!j || j.__error) break;
        for (const rg of j["release-groups"] || []) if (isCastRecording(rg, titles, creators)) hits.set(rg.id, rg);
        if ((j["release-groups"] || []).length < 100) break;
      }
    }
  }
  for (const id of OVR.addRecordings?.[show.slug] || []) hits.set(id, { id, title: "", added: true });
  for (const id of OVR.excludeRecordings || []) hits.delete(id);
  return [...hits.values()].map(rg => ({
    id: rg.id, title: rg.title, date: rg["first-release-date"] || "",
    artist: (rg["artist-credit"] || []).map(a => a.name + (a.joinphrase || "")).join(""),
  }));
}

const CREDIT_ROLES = new Set(["vocal", "performer", "performing orchestra", "conductor", "orchestrator", "chorus master", "instrument"]);
const GROUPISH = /\b(cast|ensemble|company|orchestra|chorus|band|singers|choir|players|various artists|\[unknown\]|anonymous)\b/i;

/** Pick the release to read credits from, then collect everyone credited as a performer. */
async function recordingDetail(rgId) {
  const rg = await getJSON(`${MB}/release-group/${rgId}?inc=releases+artist-credits+url-rels&fmt=json`);
  if (!rg || rg.__error) return null;
  const releases = (rg.releases || []).filter(r => r.status !== "Bootleg" && r.status !== "Pseudo-Release");
  releases.sort((a, b) => (b.barcode ? 1 : 0) - (a.barcode ? 1 : 0) || String(b.date || "").localeCompare(String(a.date || "")));
  const pick = releases.find(r => r.status === "Official") || releases[0];
  const artist = (rg["artist-credit"] || []).map(a => a.name + (a.joinphrase || "")).join("");
  const rec = {
    id: rgId, title: rg.title, date: rg["first-release-date"] || "", artist,
    kind: kindOf(rg.title, `${artist} ${rg.disambiguation || ""}`),
    barcodes: uniq(releases.map(r => r.barcode).filter(b => b && /^\d{8,14}$/.test(b))).slice(0, 8),
    release: pick?.id || null, tracks: 0, credits: [], musicians: [],
    urls: (rg.relations || []).filter(r => r.url?.resource).map(r => r.url.resource).filter(u => /spotify|apple|amazon|deezer|tidal/.test(u)),
    fetched: new Date().toISOString(),
  };
  if (!pick) return rec;
  const rel = await getJSON(`${MB}/release/${pick.id}?inc=artist-credits+recordings+artist-rels+recording-level-rels+url-rels&fmt=json`);
  if (!rel || rel.__error) return rec;
  rec.urls = uniq([...rec.urls, ...(rel.relations || []).filter(r => r.url?.resource).map(r => r.url.resource).filter(u => /spotify|apple|amazon|deezer|tidal/.test(u))]);
  const people = new Map();   // name -> {name, mbid, tracks:Set, roles:Set}
  const musicians = new Map();
  const add = (map, artist, role, track) => {
    if (!artist?.name || GROUPISH.test(artist.name)) return;
    const p = map.get(artist.id || artist.name) || { name: artist.name, mbid: artist.id || null, tracks: new Set(), roles: new Set() };
    if (track) p.tracks.add(track);
    if (role) p.roles.add(role);
    map.set(artist.id || artist.name, p);
  };
  for (const r of rel.relations || []) {
    if (r["target-type"] !== "artist") continue;
    if (r.type === "vocal" || r.type === "performer") add(people, r.artist, (r.attributes || []).join(" ") || r.type, null);
    else if (CREDIT_ROLES.has(r.type)) add(musicians, r.artist, r.type, null);
  }
  for (const m of rel.media || []) for (const t of m.tracks || []) {
    rec.tracks++;
    for (const ac of t["artist-credit"] || t.recording?.["artist-credit"] || []) add(people, ac.artist, null, t.title);
    for (const r of t.recording?.relations || []) {
      if (r["target-type"] !== "artist") continue;
      if (r.type === "vocal" || r.type === "performer") add(people, r.artist, (r.attributes || []).join(" ") || null, t.title);
      else if (CREDIT_ROLES.has(r.type)) add(musicians, r.artist, (r.attributes || []).join(" ") || r.type, null);
    }
  }
  const pack = m => [...m.values()].map(p => ({ name: p.name, mbid: p.mbid, n: p.tracks.size, roles: [...p.roles].slice(0, 4) }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  rec.credits = pack(people);
  rec.musicians = pack(musicians).filter(p => !rec.credits.some(c => c.name === p.name)).slice(0, 80);
  return rec;
}

export async function run(o = opts()) {
  let shows = listJSON(path.join(SRC, "shows")).map(f => readJSON(f)).filter(Boolean);
  if (o.only) { const want = o.only.toLowerCase().split(",").map(x => x.trim()).filter(Boolean); shows = shows.filter(s => want.some(w => s.title.toLowerCase().includes(w))); }
  // Most-decorated shows first, so a partial run still covers the shows people look for most.
  shows.sort((a, b) => b.awards.filter(x => x.won).length - a.awards.filter(x => x.won).length || (b.year || 0) - (a.year || 0));
  shows = shows.slice(0, o.limit);

  let searched = 0, detailed = 0;
  for (const show of shows) {
    if (o.timeUp()) break;
    const f = path.join(SEARCH, show.slug + ".json");
    const prev = readJSON(f);
    if (!prev || daysAgo(prev.searched) > 30) {
      const hits = await searchShow(show);
      writeJSON(f, { show: show.slug, searched: new Date().toISOString(), hits });
      searched++;
    }
    const hits = readJSON(f).hits;
    for (const h of hits) {
      if (o.timeUp()) break;
      const rf = path.join(RECS, h.id + ".json");
      const have = readJSON(rf);
      if (have && daysAgo(have.fetched) < 180) continue;
      const d = await recordingDetail(h.id);
      if (d) { writeJSON(rf, { ...have, ...d, link: have?.link }); detailed++; }
    }
    if ((searched + detailed) % 25 === 0) log(`mb · searched ${searched} shows · read ${detailed} albums`);
  }
  log(`mb done · searched ${searched} · read ${detailed}`);
  return { searched, detailed };
}

if (import.meta.url === `file://${process.argv[1]}`) run().then(r => log("done", r));

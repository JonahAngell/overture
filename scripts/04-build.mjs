// Step 4: join shows, recordings and people into the files the website reads.
import fs from "node:fs";
import path from "node:path";
import { keepRecording } from "./02-mb.mjs";
import { isStageWork } from "./01-wiki.mjs";
import { SRC, OUT, readJSON, writeJSON, listJSON, norm, slugify, uniq, log } from "./lib/util.mjs";

const CONFIG = readJSON(path.join(SRC, "config.json"));
const OVR = readJSON(path.join(SRC, "overrides.json"), {});
const KIND_ORDER = ["Broadway", "Off-Broadway", "London / West End", "Broadway revival", "Revival", "Tour", "Studio cast", "Concept album", "Concert / live", "Film / TV", "International", "Other"];

const GENRE_SKIP = /^(\d{4}|broadway|west end|off-broadway|off-off-broadway|original|american|british|english|canadian|australian|lost|unproduced|musicals? )|^(musicals|operas)$|(award|winning|nominated)/i;

export function facetsFromCats(cats) {
  const g = [], basis = [], setting = [], by = [];
  for (const c of cats) {
    let m;
    if ((m = c.match(/^Musicals based on (.+)$/i))) basis.push(cap(m[1]));
    else if ((m = c.match(/^Musicals set in (.+)$/i))) setting.push(m[1]);
    else if ((m = c.match(/^(?:Musicals|Rock operas|Operas) by (.+)$/i))) by.push(m[1]);
    else if ((m = c.match(/^(.+?) musicals$/i)) && !GENRE_SKIP.test(m[1] + " ")) g.push(cap(m[1]));
    else if (/^Rock operas$/i.test(c)) g.push("Rock opera");
  }
  return { g: uniq(g), basis: uniq(basis), setting: uniq(setting), by: uniq(by) };
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

export function majorAwards(show) {
  const keys = new Set();
  for (const a of show.awards) {
    if (!a.won) continue;
    for (const m of CONFIG.majorAwards) if (new RegExp(m.award, "i").test(a.award) && new RegExp(m.category, "i").test(a.category)) keys.add(m.key);
    if (/^Tony/i.test(a.award)) keys.add("Tony winner");
    if (/Olivier/i.test(a.award)) keys.add("Olivier winner");
    if (/Grammy/i.test(a.award)) keys.add("Grammy winner");
  }
  for (const c of show.cats) if (CONFIG.awardCategories[c]) keys.add(CONFIG.awardCategories[c]);
  if (keys.has("Pulitzer Prize for Drama")) keys.delete("Obie Award") || true;
  return [...keys].sort();
}

export function build() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const shows = listJSON(path.join(SRC, "shows")).map(f => readJSON(f)).filter(s => s && isStageWork(s) && !(OVR.hideShows || []).includes(s.slug));
  const recFiles = new Map(listJSON(path.join(SRC, "recordings")).map(f => [path.basename(f, ".json"), f]));
  const people = new Map(); // norm(name) -> {name, wiki, mbid, stage:[], recs:[]}
  const person = (name, extra = {}) => {
    const k = norm(name);
    if (!k || k.length < 3) return null;
    let p = people.get(k);
    if (!p) people.set(k, p = { name, wiki: null, mbid: null, stage: [], recs: [] });
    if (extra.wiki && !p.wiki) p.wiki = extra.wiki;
    if (extra.mbid && !p.mbid) p.mbid = extra.mbid;
    return p;
  };

  const index = [];
  let recCount = 0, amazonCount = 0;
  for (const s of shows) {
    const search = readJSON(path.join(SRC, "mb-search", s.slug + ".json"));
    const recs = [];
    for (const h of search?.hits || []) {
      const r = readJSON(recFiles.get(h.id) || "");
      const base = r || { id: h.id, title: h.title, date: h.date, artist: h.artist, credits: [], musicians: [] };
      if (!(OVR.addRecordings?.[s.slug] || []).includes(base.id) && !keepRecording({ ...base, kind: base.kind }, s)) continue;
      recs.push({
        id: base.id, title: base.title || h.title,
        year: +((base.title || h.title || "").match(/\b(19[2-9]\d|20[0-4]\d)\b/)?.[1] || (base.date || h.date || "").slice(0, 4)) || null,
        kind: base.kind || "Other", artist: base.artist || h.artist,
        amazon: OVR.amazon?.[base.id] || base.link?.amazon || null, apple: base.link?.apple || null, spotify: base.link?.spotify || null,
        // album.link's public page for this exact album lists its Amazon Music link (no API involved).
        via: !(OVR.amazon?.[base.id] || base.link?.amazon) && (base.link?.apple || base.link?.spotify)
          ? "https://album.link/" + (base.link.apple || base.link.spotify).replace(/[?&]uo=\d+/, "") : null,
        tracks: base.tracks || 0, credits: (base.credits || []).map(c => ({ name: c.name, n: c.n, roles: c.roles })),
        musicians: (base.musicians || []).length, pending: !r,
      });
    }
    recs.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || (a.year || 9999) - (b.year || 9999));
    recCount += recs.length;
    amazonCount += recs.filter(r => r.amazon || r.via).length;

    // Who sings on any recording of this show.
    const onRec = new Map();
    for (const r of recs) for (const c of r.credits) {
      const k = norm(c.name);
      if (!onRec.has(k)) onRec.set(k, []);
      onRec.get(k).push(r.id);
      const p = person(c.name, { mbid: c.mbid });
      p?.recs.push({ s: s.slug, t: s.title, r: r.id, rt: r.title, y: r.year, k: r.kind, n: c.n, a: r.amazon, v: r.via });
    }

    const casts = s.casts.map(pr => ({
      production: pr.production,
      roles: pr.roles.map(x => {
        const p = person(x.name, { wiki: x.wiki });
        const recIds = onRec.get(norm(x.name)) || [];
        p?.stage.push({ s: s.slug, t: s.title, role: x.role, prod: pr.production, rec: recIds.length > 0 });
        return { role: x.role, name: x.name, rec: recIds.length > 0 };
      }),
    }));

    const f = facetsFromCats(s.cats);
    const composers = uniq([...s.music.map(p => p.name), ...s.lyrics.map(p => p.name), ...f.by]);
    const aw = majorAwards(s);
    const topNames = uniq(casts.flatMap(c => c.roles.map(r => r.name))).slice(0, 12);

    writeJSON(path.join(OUT, "shows", s.slug + ".json"), {
      id: s.slug, title: s.title, year: s.year, tags: s.tags, wiki: s.wiki, wd: s.wd, poster: s.poster,
      music: s.music.map(p => p.name), lyrics: s.lyrics.map(p => p.name), book: s.book.map(p => p.name),
      basis: s.basis, productions: s.productions, genres: f.g, basedOn: f.basis, setting: f.setting,
      majors: aw, awards: s.awards, casts, recordings: recs,
    });
    index.push({
      id: s.slug, t: s.title, y: s.year, v: s.tags, g: f.g, b: f.basis, st: f.setting, c: composers, aw,
      nr: recs.length, na: recs.filter(r => r.amazon || r.via).length, p: topNames,
      wins: s.awards.filter(a => a.won).length,
    });
  }

  // People: one file each, and a compact index for search.
  const pIndex = [];
  const used = new Set();
  for (const p of people.values()) {
    if (!p.stage.length && !p.recs.length) continue;
    let slug = slugify(p.name);
    while (used.has(slug)) slug += "-x";
    used.add(slug);
    p.slug = slug;
    const showsIn = uniq([...p.stage.map(x => x.s), ...p.recs.map(x => x.s)]);
    pIndex.push([slug, p.name, p.stage.length, p.recs.length, showsIn.length]);
    writeJSON(path.join(OUT, "people", slug + ".json"), { name: p.name, wiki: p.wiki, mbid: p.mbid, stage: p.stage, recs: p.recs });
  }
  pIndex.sort((a, b) => b[4] - a[4] || a[1].localeCompare(b[1]));
  writeJSON(path.join(OUT, "people.json"), pIndex);

  index.sort((a, b) => (b.y || 0) - (a.y || 0));
  const meta = { built: new Date().toISOString(), shows: index.length, recordings: recCount, amazon: amazonCount, people: pIndex.length };
  writeJSON(path.join(OUT, "index.json"), { meta, shows: index });
  log("built", meta);
  return meta;
}

if (import.meta.url === `file://${process.argv[1]}`) build();

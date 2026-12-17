// Step 1: find every show in the chosen Wikipedia categories and parse its article.
// Output: data-src/shows/<slug>.json, one compact record per show. Unchanged articles are skipped.
import fs from "node:fs";
import path from "node:path";
import { getJSON } from "./lib/http.mjs";
import { SRC, readJSON, writeJSON, slugify, uniq, opts, log } from "./lib/util.mjs";
import { sections, template, tables, plain, namesIn, creditNames, links, stripNoise } from "./lib/wikitext.mjs";

const API = "https://en.wikipedia.org/w/api.php";
const CONFIG = readJSON(path.join(SRC, "config.json"));
const SHOWS = path.join(SRC, "shows");
const titleIndexFile = path.join(SRC, "wiki-titles.json");

async function categoryMembers(cat, depth, seen = new Set()) {
  if (seen.has(cat)) return [];
  seen.add(cat);
  const out = [];
  let cont = {};
  do {
    const q = new URLSearchParams({ action: "query", list: "categorymembers", cmtitle: cat, cmlimit: "500",
      cmtype: depth > 0 ? "page|subcat" : "page", format: "json", formatversion: "2", ...cont });
    const j = await getJSON(`${API}?${q}`);
    if (!j || j.__error) break;
    for (const m of j.query.categorymembers) {
      if (m.ns === 14) {
        if (!CONFIG.skipSubcategories.some(re => new RegExp(re, "i").test(m.title)))
          out.push(...await categoryMembers(m.title, depth - 1, seen));
      } else if (m.ns === 0) out.push(m.title);
    }
    cont = j.continue ?? null;
  } while (cont);
  return out;
}

const NOT_SHOW_TITLE = /\((\d{4} )?(film|album|soundtrack|tv series|miniseries|song|novel|book|play|opera film|documentary|video game|concert|mixtape)\)$|mixtape|highlights from|in concert|dream cast|staged concert/i;

/** A stage musical (or opera / rock opera with a stage life), not a film, album or concert of one. */
export function isStageWork(rec) {
  if (NOT_SHOW_TITLE.test(rec.wiki || "")) return false;
  if (rec.box === "musical") return true;
  return (rec.cats || []).some(c => /^\d{4} (musicals|operas|rock operas)$/i.test(c)) && rec.box !== "film" && rec.box !== "album";
}

export function parseArticle(title, wikitext, meta = {}) {
  const text = wikitext;
  const cats = uniq([...text.matchAll(/\[\[\s*Category\s*:\s*([^\]|]+)/gi)].map(m => m[1].trim()));
  const box = template(text, /\{\{\s*Infobox[ _](musical|opera|album|play)/i) || {};
  const boxKind = (text.match(/\{\{\s*Infobox[ _](musical|opera|album|play|film|television|concert tour)/i)?.[1] || "").toLowerCase().replace("television", "film");
  const name = plain(box.name || "") || title.replace(/\s*\((musical|opera|album|rock opera|song cycle|play)[^)]*\)\s*$/i, "");

  // Year of first production: "1981 musicals" category, else first year mentioned in the infobox productions.
  const yearCat = cats.map(c => c.match(/^(\d{4}) (musicals|operas|albums|rock operas)$/)?.[1]).find(Boolean);
  const yearBox = (plain(box.productions || "").match(/\b(1[89]\d\d|20\d\d)\b/) || [])[1];
  const year = +(yearCat || yearBox) || null;

  const credit = k => creditNames(box[k]);
  const music = credit("music"), lyrics = credit("lyrics"), book = credit("book");

  // Casts: tables whose first header is Character/Role, inside cast-like sections.
  const casts = [];
  const awards = [];
  for (const sec of sections(text)) {
    const pathStr = sec.path.join(" / ");
    for (const grid of tables(sec.body)) {
      if (!grid.length) continue;
      const head = grid[0].map(c => (c?.text || "").toLowerCase());
      if (/^(character|role|roles|part)s?\b/.test(head[0] || "") && /cast|role|character|production|replacement|notable/i.test(pathStr + " " + head.join(" "))) {
        parseCastGrid(grid, casts);
      } else if (head.some(h => /result|outcome/.test(h)) && head.some(h => /award|ceremony/.test(h))) {
        parseAwardGrid(grid, awards, sec.title);
      }
    }
  }

  const productions = plain(box.productions || "").split("\n").filter(Boolean).slice(0, 30);
  const basis = plain(box.basis || "");
  return {
    title: name, wiki: title, year, cats, box: boxKind,
    music, lyrics, book, basis, productions,
    casts, awards,
    wd: meta.wd || null, poster: meta.poster || null, revid: meta.revid || null,
  };
}

function parseCastGrid(grid, casts) {
  // Header rows: leading rows made only of header cells (besides the first column).
  let h = 0;
  while (h < grid.length && grid[h].slice(1).every(c => !c || c.header)) h++;
  if (h === 0) h = 1;
  const width = Math.max(...grid.map(r => r.length));
  const prodName = [];
  for (let c = 1; c < width; c++) {
    const parts = [];
    for (let r = 0; r < h; r++) { const t = grid[r][c]?.text; if (t && !parts.includes(t)) parts.push(t.replace(/\n/g, " ")); }
    prodName[c] = parts.join(" ").trim() || `Production ${c}`;
  }
  for (let r = h; r < grid.length; r++) {
    const row = grid[r];
    const role = row[0]?.text?.split("\n")[0];
    if (!role || role.length > 70) continue;
    let prevCell = null;
    for (let c = 1; c < width; c++) {
      const cell = row[c];
      if (!cell) continue;
      // A colspan cell repeats across productions: credit each production.
      for (const p of namesIn(cell)) {
        let prod = casts.find(x => x.production === prodName[c]);
        if (!prod) casts.push(prod = { production: prodName[c], roles: [] });
        prod.roles.push({ role, ...p });
      }
      prevCell = cell;
    }
  }
}

function parseAwardGrid(grid, awards, sectionTitle) {
  const head = grid[0].map(c => (c?.text || "").toLowerCase());
  const col = re => head.findIndex(h => re.test(h));
  const cY = col(/^year/), cA = col(/award|ceremony/), cC = col(/category/), cN = col(/nominee|recipient|work/), cR = col(/result|outcome/);
  for (const row of grid.slice(1)) {
    if (row.every(c => c?.header)) continue;
    const result = (row[cR]?.text || "").toLowerCase();
    if (!result) continue;
    const award = (row[cA]?.text || "").replace(/^\d+(st|nd|rd|th)\s+/i, "").replace(/\n.*/s, "").trim();
    const category = (row[cC]?.text || "").replace(/\n.*/s, "").trim();
    const nominee = cN >= 0 && row[cN] !== row[cC] ? (row[cN]?.text || "").replace(/\n/g, ", ") : "";
    const year = +((row[cY]?.text || "").match(/\d{4}/)?.[0]) || null;
    if (!award || !category) continue;
    awards.push({ year, award, category, nominee, won: /won|winner|honou?red/.test(result), production: sectionTitle });
  }
}

async function fetchBatch(titles) {
  const q = new URLSearchParams({
    action: "query", prop: "revisions|pageprops|pageimages", rvprop: "content|ids", rvslots: "main",
    ppprop: "wikibase_item", piprop: "name", pilicense: "any", redirects: "1",
    titles: titles.join("|"), format: "json", formatversion: "2",
  });
  const j = await getJSON(`${API}?${q}`);
  if (!j || j.__error) return [];
  return j.query.pages.filter(p => !p.missing && p.revisions);
}

async function fetchRevids(titles) {
  const q = new URLSearchParams({ action: "query", prop: "revisions", rvprop: "ids", redirects: "1",
    titles: titles.join("|"), format: "json", formatversion: "2" });
  const j = await getJSON(`${API}?${q}`);
  const m = new Map();
  for (const p of j?.query?.pages || []) if (p.revisions) m.set(p.title, p.revisions[0].revid);
  for (const r of j?.query?.redirects || []) if (m.has(r.to)) m.set(r.from, m.get(r.to));
  return m;
}

export async function run(o = opts()) {
  // 1. Titles per category, tagged with where the show played.
  const tagged = new Map();
  for (const { category, tag, depth } of CONFIG.categories) {
    const titles = await categoryMembers(category, depth ?? 0);
    log(`${category}: ${titles.length} pages`);
    for (const t of titles) {
      if (CONFIG.skipTitles.some(re => new RegExp(re, "i").test(t))) continue;
      tagged.set(t, uniq([...(tagged.get(t) || []), tag]));
    }
  }
  for (const t of CONFIG.extraTitles) tagged.set(t.title, uniq([...(tagged.get(t.title) || []), ...t.tags]));

  let titles = [...tagged.keys()].sort();
  if (o.only) { const want = o.only.toLowerCase().split(",").map(x => x.trim()).filter(Boolean); titles = titles.filter(t => want.some(w => t.toLowerCase().includes(w))); }
  titles = titles.slice(0, o.limit);
  log(`${titles.length} shows to check`);

  const index = readJSON(titleIndexFile, {}); // wiki title -> {slug, revid}
  let parsed = 0, skipped = 0;
  for (let i = 0; i < titles.length && !o.timeUp(); i += 50) {
    const batch = titles.slice(i, i + 50);
    const revs = await fetchRevids(batch);
    const stale = batch.filter(t => !index[t] || index[t].revid !== revs.get(t));
    const keep = t => index[t] && !index[t].skipped;
    skipped += batch.length - stale.length;
    // Keep tags current even when the article did not change.
    for (const t of batch.filter(t => !stale.includes(t) && keep(t))) {
      const f = path.join(SHOWS, index[t].slug + ".json");
      const rec = readJSON(f);
      if (rec && rec.tags?.join() !== tagged.get(t).join()) { rec.tags = tagged.get(t); writeJSON(f, rec); }
    }
    for (let k = 0; k < stale.length; k += 25) {
      const pages = await fetchBatch(stale.slice(k, k + 25));
      for (const p of pages) {
        const wt = p.revisions[0].slots.main.content;
        if (/^#redirect/i.test(wt)) continue;
        const rec = parseArticle(p.title, wt, { wd: p.pageprops?.wikibase_item, poster: p.pageimage || null, revid: p.revisions[0].revid });
        const original = batch.find(t => t === p.title) ?? stale.find(t => revs.get(t) === p.revisions[0].revid) ?? p.title;
        rec.tags = tagged.get(original) || tagged.get(p.title) || [];
        // Films, albums and concerts of a show, and band rock operas: keep only stage works.
        const conceptOnly = rec.tags.every(t => t === "Concept / studio") && rec.box !== "musical" && !rec.cats.some(c => /musicals\b/i.test(c));
        if (conceptOnly || !isStageWork(rec)) {
          const old = index[original]?.slug; if (old) fs.rmSync(path.join(SHOWS, old + ".json"), { force: true });
          index[original] = { slug: null, revid: p.revisions[0].revid, skipped: true }; continue;
        }
        const slug = index[original]?.slug || uniqueSlug(rec.title, rec.year, index);
        rec.slug = slug;
        writeJSON(path.join(SHOWS, slug + ".json"), rec);
        index[original] = { slug, revid: p.revisions[0].revid };
        parsed++;
      }
    }
    writeJSON(titleIndexFile, index, true);
    log(`wiki ${Math.min(i + 50, titles.length)}/${titles.length} · parsed ${parsed} · unchanged ${skipped}`);
  }
  return { parsed, skipped };
}

function uniqueSlug(title, year, index) {
  const taken = new Set(Object.values(index).map(v => v.slug).filter(Boolean));
  let s = slugify(title);
  if (taken.has(s)) s = slugify(`${title} ${year || ""}`);
  let n = 2, base = s;
  while (taken.has(s)) s = `${base}-${n++}`;
  return s;
}

if (import.meta.url === `file://${process.argv[1]}`) run().then(r => log("done", r));

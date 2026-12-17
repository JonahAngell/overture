// Overture front end: no framework, hash routes #/, #/show/<id>, #/person/<id>.
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const enc = encodeURIComponent;
const view = $("#view");

let DB = null, PEOPLE = null;
const showCache = new Map();

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("ov:" + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ov:" + k, JSON.stringify(v)); } catch {} },
};
let st = Object.assign({ tab: "v", f: {}, sort: "new", amazon: false, mode: "carousel", sel: null, limit: 120 }, store.get("state", {}));
st.limit = 120;
const save = () => store.set("state", { tab: st.tab, f: st.f, sort: st.sort, amazon: st.amazon, mode: st.mode, sel: st.sel });

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
const loadShow = async id => showCache.get(id) || (showCache.set(id, await getJSON(`data/shows/${enc(id)}.json`)), showCache.get(id));
const loadPeople = async () => PEOPLE || (PEOPLE = await getJSON("data/people.json").catch(() => []));

/* ---------- covers: original deco tiles, one design per title ---------- */
const PAL = [["#0f3d3e","#e6c46a"],["#5a1a2b","#f0cf8e"],["#1b2440","#dcb85e"],["#141414","#d1ab52"],["#244a38","#efdca5"],["#6b2d1e","#f3d08a"],["#2b1d3a","#e8c66e"],["#0f2f4f","#f2d48b"],["#3d3a12","#f4e3a8"],["#40142f","#efc27a"]];
const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const MOTIFS = [
  a => `<g stroke="${a}" stroke-width="1.2" fill="none" opacity=".55">${Array.from({ length: 13 }, (_, i) => { const t = Math.PI * i / 12; return `<line x1="100" y1="320" x2="${(100 - Math.cos(t) * 240).toFixed(1)}" y2="${(320 - Math.sin(t) * 240).toFixed(1)}"/>`; }).join("")}</g><g fill="none" stroke="${a}" opacity=".8"><circle cx="100" cy="320" r="70"/><circle cx="100" cy="320" r="86"/></g>`,
  a => `<g fill="none" stroke="${a}" opacity=".6" stroke-width="1.4">${[40, 60, 80, 100, 120].map(r => `<path d="M${100 - r} 320V${300 - r * .6}a${r} ${r} 0 0 1 ${r * 2} 0V320"/>`).join("")}</g>`,
  a => `<g fill="none" stroke="${a}" opacity=".55" stroke-width="1.6">${Array.from({ length: 7 }, (_, i) => `<path d="M0 ${200 + i * 18}L100 ${150 + i * 18}L200 ${200 + i * 18}"/>`).join("")}</g>`,
  a => `<g fill="none" stroke="${a}" opacity=".55" stroke-width="1.2">${[0, 50, 100, 150, 200].map(x => `<path d="M${x - 25} 320a25 25 0 0 1 50 0M${x - 17} 320a17 17 0 0 1 34 0M${x - 9} 320a9 9 0 0 1 18 0"/>`).join("")}${[25, 75, 125, 175].map(x => `<path d="M${x - 25} 296a25 25 0 0 1 50 0M${x - 15} 296a15 15 0 0 1 30 0"/>`).join("")}</g>`,
  a => `<g fill="${a}" opacity=".22"><path d="M30 320V280H50V250H70V220H90V190H110V220H130V250H150V280H170V320Z"/></g><g fill="none" stroke="${a}" opacity=".7"><path d="M30 320V280H50V250H70V220H90V190H110V220H130V250H150V280H170V320"/><line x1="100" y1="190" x2="100" y2="140"/><path d="M92 150L100 132L108 150Z"/></g>`,
  a => `<g stroke="${a}" opacity=".5" stroke-width="1">${Array.from({ length: 11 }, (_, i) => `<line x1="${20 + i * 16}" y1="190" x2="${20 + i * 16}" y2="320"/>`).join("")}</g><g fill="none" stroke="${a}" opacity=".85" stroke-width="1.4"><path d="M100 170L130 205L100 240L70 205Z"/><path d="M100 185L118 205L100 225L82 205Z"/></g>`,
];
function cover(s, { tag = "button", sel = false } = {}) {
  const h = hash(s.t), [b, a] = PAL[h % PAL.length], m = MOTIFS[(h >>> 4) % MOTIFS.length];
  const L = s.t.length, longest = Math.max(...s.t.split(/\s+/).map(w => w.length));
  const fs = Math.min(L > 34 ? 15 : L > 24 ? 18 : L > 16 ? 21 : L > 10 ? 25 : L > 6 ? 30 : 35, 300 / longest);
  const who = (s.c || [])[0] || "";
  const attrs = tag === "a" ? `href="#/show/${enc(s.id)}"` : `type="button" data-id="${esc(s.id)}"`;
  return `<${tag} class="cv${sel ? " sel" : ""}" ${attrs} style="--b:${b};--a:${a}" aria-label="${esc(s.t)}${s.y ? ", " + s.y : ""}">
    <span class="mh">OVERTURE</span>
    <svg viewBox="0 0 200 320" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${m(a)}</svg>
    <span class="tt" style="font-size:${(fs / 2.2).toFixed(2)}cqw">${esc(s.t)}</span>
    <span class="yr">${s.y || ""}${who ? "<br>" + esc(who) : ""}</span></${tag}>`;
}

/* ---------- links ---------- */
const amazonSearch = (title) => `https://music.amazon.com/search/${enc(title.replace(/[()[\]:]/g, " ").replace(/\s+/g, " ").trim())}`;
function listenButtons(r, showTitle) {
  const out = [];
  if (r.amazon) out.push(`<a class="btn solid small" href="${esc(r.amazon)}" target="_blank" rel="noopener">Amazon Music ›</a>`);
  else if (r.via) out.push(`<a class="btn solid small" href="${esc(r.via)}" target="_blank" rel="noopener" title="Opens this exact album on album.link; tap Amazon Music there">Amazon Music ›</a>`);
  else out.push(`<a class="btn small" href="${esc(amazonSearch(r.title && !r.title.toLowerCase().startsWith(showTitle.toLowerCase().slice(0, 6)) ? showTitle + " " + r.title : r.title || showTitle))}" target="_blank" rel="noopener" title="No direct album link yet">Search Amazon</a>`);
  if (r.apple) out.push(`<a class="btn small" href="${esc(r.apple)}" target="_blank" rel="noopener">Apple</a>`);
  return out.join("");
}
const wikiUrl = t => `https://en.wikipedia.org/wiki/${enc(t.replace(/ /g, "_"))}`;
const posterUrl = f => `https://en.wikipedia.org/wiki/File:${enc(f.replace(/ /g, "_"))}`;

/* ---------- browse ---------- */
const FACETS = [
  ["v", "Where", s => s.v],
  ["g", "Genre", s => s.g],
  ["c", "Composer", s => s.c],
  ["d", "Decade", s => s.y ? [Math.floor(s.y / 10) * 10 + "s"] : []],
  ["aw", "Award", s => s.aw],
  ["b", "Based on", s => s.b],
  ["st", "Setting", s => s.st],
];
const facetVals = (s, k) => FACETS.find(f => f[0] === k)[2](s) || [];

function matches(s, skip) {
  for (const [k] of FACETS) {
    if (k === skip || !st.f[k]) continue;
    if (!facetVals(s, k).includes(st.f[k])) return false;
  }
  if (st.amazon && !s.na) return false;
  return true;
}

function sorted(list) {
  const key = t => t.replace(/^(The|A|An) /, "");
  const by = {
    new: (a, b) => (b.y || 0) - (a.y || 0),
    old: (a, b) => (a.y || 9999) - (b.y || 9999),
    az: (a, b) => key(a.t).localeCompare(key(b.t)),
    recs: (a, b) => b.nr - a.nr || (b.y || 0) - (a.y || 0),
    awards: (a, b) => b.wins - a.wins || (b.y || 0) - (a.y || 0),
  }[st.sort] || ((a, b) => 0);
  return list.slice().sort(by);
}

let list = [];
function renderBrowse() {
  if (!DB) return;
  list = sorted(DB.shows.filter(s => matches(s)));
  if (!list.some(s => s.id === st.sel)) st.sel = list[0]?.id || null;
  const tabs = FACETS.map(([k, n]) => `<button role="tab" data-k="${k}" aria-selected="${st.tab === k}" class="${st.f[k] ? "has" : ""}">${n}</button>`).join("");
  const pills = FACETS.filter(([k]) => st.f[k]).map(([k, n]) => `<button class="pill" data-clear="${k}" aria-label="Remove ${esc(n)} filter">${esc(st.f[k])} ✕</button>`).join("");
  view.innerHTML = `
  <section class="filters wrap" aria-label="Filters">
    <div class="tabs" role="tablist">${tabs}</div>
    <div id="chipzone"></div>
    <div class="active">
      <span>${list.length.toLocaleString()} show${list.length === 1 ? "" : "s"}</span>${pills}
      ${pills || st.amazon ? `<button class="linkbtn" id="clr">Clear all</button>` : ""}
      <div class="tools">
        <label><input type="checkbox" id="amz" ${st.amazon ? "checked" : ""}> Has an Amazon link</label>
        <select id="sort" aria-label="Sort">
          ${[["new", "Newest"], ["old", "Oldest"], ["az", "Title A–Z"], ["recs", "Most recordings"], ["awards", "Most awards"]].map(([v, l]) => `<option value="${v}" ${st.sort === v ? "selected" : ""}>${l}</option>`).join("")}
        </select>
        <button class="btn small ${st.mode === "grid" ? "on" : ""}" id="mode">${st.mode === "grid" ? "Carousel" : "Grid"}</button>
      </div>
    </div>
  </section>
  <section aria-label="Shows" id="shelf"></section>
  <section class="quick" id="quick" aria-live="polite"></section>`;
  renderChips();
  renderShelf();
  renderQuick();
}

function renderChips() {
  const k = st.tab, cnt = {};
  DB.shows.filter(s => matches(s, k)).forEach(s => facetVals(s, k).forEach(v => cnt[v] = (cnt[v] || 0) + 1));
  if (st.f[k] && !cnt[st.f[k]]) cnt[st.f[k]] = 0;
  let e = Object.entries(cnt);
  if (k === "d") e.sort((a, b) => b[0].localeCompare(a[0]));
  else e.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const many = e.length > 40;
  const find = (document.getElementById("chipfind")?.value || "").toLowerCase();
  if (find) e = e.filter(([v]) => v.toLowerCase().includes(find));
  $("#chipzone").innerHTML = `${many ? `<input class="chipfind" id="chipfind" type="search" placeholder="Filter ${esc(FACETS.find(f => f[0] === k)[1].toLowerCase())} list" value="${esc(find)}" aria-label="Filter this list">` : ""}
    <div class="chips ${many ? "wrapped" : ""}">${e.slice(0, 400).map(([v, n]) => `<button class="chip${st.f[k] === v ? " on" : ""}" data-v="${esc(v)}" aria-pressed="${st.f[k] === v}">${esc(v)}<small>${n}</small></button>`).join("")}</div>`;
  const cf = document.getElementById("chipfind");
  if (cf && find) { cf.focus(); cf.setSelectionRange(cf.value.length, cf.value.length); }
}

function renderShelf() {
  const shelf = $("#shelf");
  if (!list.length) { shelf.innerHTML = `<div class="empty">No shows match. Try removing a filter.</div>`; return; }
  if (st.mode === "grid") {
    shelf.innerHTML = `<div class="wrap"><div class="grid">${list.slice(0, st.limit).map(s => cover(s, { sel: s.id === st.sel })).join("")}</div>
      ${list.length > st.limit ? `<div class="more"><button class="btn" id="more">Show more (${(list.length - st.limit).toLocaleString()} left)</button></div>` : ""}</div>`;
  } else {
    const i = Math.max(0, list.findIndex(s => s.id === st.sel));
    const start = Math.max(0, Math.min(i - 40, list.length - st.limit));
    const win = list.slice(start, start + Math.max(st.limit, 80));
    shelf.innerHTML = `<div class="track" id="track" tabindex="0" aria-label="Covers; use arrow keys">${win.map(s => cover(s, { sel: s.id === st.sel })).join("")}</div>
      <div class="nav"><button id="prev" aria-label="Previous show">‹</button><span id="count">${i + 1} of ${list.length.toLocaleString()}</span><button id="next" aria-label="Next show">›</button></div>`;
    requestAnimationFrame(() => scrollToSel(false));
  }
}

function scrollToSel(smooth = true) {
  const b = document.querySelector(`.cv[data-id="${CSS.escape(st.sel || "")}"]`);
  b?.scrollIntoView({ inline: "center", block: "nearest", behavior: smooth && !matchMedia("(prefers-reduced-motion:reduce)").matches ? "smooth" : "auto" });
}

function select(id, scroll = true) {
  st.sel = id; save();
  const inDom = document.querySelector(`.cv[data-id="${CSS.escape(id)}"]`);
  if (!inDom && st.mode !== "grid") renderShelf();
  document.querySelectorAll(".cv").forEach(b => b.classList.toggle("sel", b.dataset.id === id));
  const c = $("#count"); if (c) c.textContent = `${list.findIndex(s => s.id === id) + 1} of ${list.length.toLocaleString()}`;
  if (scroll) scrollToSel();
  renderQuick();
}
function step(d) {
  const i = list.findIndex(s => s.id === st.sel);
  const n = list[(i + d + list.length) % list.length];
  if (n) select(n.id);
}

async function renderQuick() {
  const q = $("#quick");
  if (!q || !st.sel) { if (q) q.innerHTML = ""; return; }
  const id = st.sel;
  q.innerHTML = `<div class="wrap"><p class="muted">Loading…</p></div>`;
  let s;
  try { s = await loadShow(id); } catch { q.innerHTML = `<div class="wrap"><p class="muted">Couldn't load this show.</p></div>`; return; }
  if (st.sel !== id) return;
  const top = s.recordings.slice(0, 6);
  q.innerHTML = `<div class="wrap two">
    <div>
      <h2 class="title">${esc(s.title)}</h2>
      <p class="meta">${[s.year, (s.tags || []).join(" · ")].filter(Boolean).map(esc).join(" · ")}</p>
      ${credLine(s)}
      ${s.majors?.length ? `<div class="lab">Awards</div><div class="aw">${s.majors.map(a => `<span>${esc(a)}</span>`).join("")}</div>` : ""}
      <p style="margin-top:18px"><a class="btn" href="#/show/${enc(s.id)}">Full show page: casts, credits, every recording ›</a></p>
    </div>
    <div>
      <h3 style="font-size:26px;color:var(--gold2)">Listen</h3>
      <p class="note">Amazon buttons open the exact album on album.link; tap Amazon Music there. ${s.recordings.length ? `${s.recordings.length} recording${s.recordings.length === 1 ? "" : "s"}${s.recordings.length > 6 ? ", first 6 shown" : ""}` : "No recordings found yet."}</p>
      ${top.map(r => recRow(r, s, false)).join("")}
    </div></div>`;
}

function credLine(s) {
  const part = (label, names) => names?.length ? `<div class="lab">${label}</div><div class="tags">${names.map(n => `<button class="tag" data-filter="c" data-v="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : "";
  const sameML = s.music.join() === s.lyrics.join();
  return sameML ? part("Music & lyrics", s.music) + part("Book", s.book) : part("Music", s.music) + part("Lyrics", s.lyrics) + part("Book", s.book);
}

function recRow(r, s, withCredits = true) {
  const credits = r.credits || [];
  return `<div class="rec">
    <div class="row">
      <div class="info"><b><span class="kind">${esc(r.kind)}</span>${esc(r.title)}</b>
        <span class="sub">${[r.year, r.artist && r.artist !== r.title ? r.artist : "", credits.length ? `${credits.length} credited singer${credits.length === 1 ? "" : "s"}` : ""].filter(Boolean).map(esc).join(" · ")}</span></div>
      <div class="acts">${listenButtons(r, s.title)}</div>
    </div>
    ${withCredits && credits.length ? `<details><summary>Who's on this recording (${credits.length})</summary><div class="credits">${credits.map(c => `<a href="#/person/${enc(pslug(c.name))}">${esc(c.name)}</a>${c.n ? `<small>${c.n} track${c.n === 1 ? "" : "s"}</small>` : ""}`).join("")}</div>${r.musicians ? `<p class="note">Plus ${r.musicians} credited musicians and conductors.</p>` : ""}</details>` : ""}
  </div>`;
}

/* ---------- show page ---------- */
async function renderShow(id) {
  view.innerHTML = `<div class="wrap page"><p class="muted">Loading…</p></div>`;
  let s;
  try { s = await loadShow(id); } catch { view.innerHTML = `<div class="wrap page"><a class="back" href="#/">‹ All shows</a><p>That show isn't in the catalog.</p></div>`; return; }
  document.title = `${s.title} · Overture`;
  const idx = DB?.shows.find(x => x.id === s.id) || { id: s.id, t: s.title, y: s.year, c: s.music };
  const wins = s.awards.filter(a => a.won), noms = s.awards.filter(a => !a.won);
  const groups = {};
  s.recordings.forEach(r => (groups[r.kind] ||= []).push(r));
  view.innerHTML = `<div class="wrap page">
    <a class="back" href="#/">‹ All shows</a>
    <div class="hero-cv">${cover(idx, { tag: "div" })}</div>
    <h2 class="title">${esc(s.title)}</h2>
    <p class="meta">${[s.year ? `First produced ${s.year}` : "", (s.tags || []).join(" · ")].filter(Boolean).map(esc).join(" · ")}</p>
    <p class="tags" style="margin-top:12px">
      <a class="tag" href="${wikiUrl(s.wiki)}" target="_blank" rel="noopener">Wikipedia article ›</a>
      ${s.poster ? `<a class="tag" href="${posterUrl(s.poster)}" target="_blank" rel="noopener">Poster on Wikipedia ›</a>` : ""}
    </p>
    ${credLine(s)}
    ${s.basis ? `<div class="lab">Based on</div><p style="margin:0">${esc(s.basis)}</p>` : ""}
    ${s.genres.length || s.basedOn.length || s.setting.length ? `<div class="lab">Tags</div><div class="tags">${[...s.genres.map(v => ["g", v]), ...s.basedOn.map(v => ["b", "Based on " + v, v]), ...s.setting.map(v => ["st", "Set in " + v, v])].map(([k, l, v]) => `<button class="tag" data-filter="${k}" data-v="${esc(v ?? l)}">${esc(l)}</button>`).join("")}</div>` : ""}
    ${s.majors.length ? `<div class="lab">Major awards</div><div class="aw">${s.majors.map(a => `<span>${esc(a)}</span>`).join("")}</div>` : ""}
    <div style="clear:both"></div>

    <h2 style="font-size:32px;color:var(--gold2);margin-top:34px">Recordings <span class="muted" style="font-size:18px">(${s.recordings.length})</span></h2>
    ${s.recordings.length ? Object.entries(groups).map(([k, rs]) => `<div class="lab">${esc(k)}</div>${rs.map(r => recRow(r, s)).join("")}`).join("") : `<p class="muted">No recordings found yet. The catalog updates daily.</p>`}

    <h2 style="font-size:32px;color:var(--gold2);margin-top:34px">Casts</h2>
    <p class="note">From Wikipedia's cast tables. <span class="onrec">♪ on a recording</span> means the performer is also credited on at least one recording of this show.</p>
    ${s.casts.length ? `<div class="prods">${s.casts.map(p => `<div class="prod"><h3>${esc(p.production)}</h3><ul>${p.roles.map(r => `<li><span>${esc(r.role)}</span><a href="#/person/${enc(pslug(r.name))}">${esc(r.name)}</a>${r.rec ? `<em class="onrec" title="Credited on a recording of this show">♪</em>` : ""}</li>`).join("")}</ul></div>`).join("")}</div>` : `<p class="muted">Wikipedia has no cast table for this show yet. Recording credits above still list who sings.</p>`}

    <h2 style="font-size:32px;color:var(--gold2);margin-top:34px">Awards</h2>
    ${s.awards.length ? `<div class="scroll"><table><thead><tr><th>Year</th><th>Award</th><th>Category</th><th>Nominee</th><th>Result</th></tr></thead><tbody>
      ${[...wins, ...noms].map(a => `<tr${a.won ? "" : ` class="nom" hidden`}><td>${a.year || ""}</td><td>${esc(a.award)}</td><td>${esc(a.category)}</td><td>${esc(a.nominee)}</td><td>${a.won ? "Won" : "Nominated"}</td></tr>`).join("")}
    </tbody></table></div>${noms.length ? `<p><button class="btn small" id="shownoms">Show ${noms.length} nominations too</button></p>` : ""}` : `<p class="muted">No award table on Wikipedia.</p>`}
  </div>`;
  window.scrollTo(0, 0);
}

/* ---------- person page ---------- */
const pslug = n => n.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "x";

async function renderPerson(id) {
  view.innerHTML = `<div class="wrap page"><p class="muted">Loading…</p></div>`;
  let p;
  try { p = await getJSON(`data/people/${enc(id)}.json`); } catch { view.innerHTML = `<div class="wrap page"><a class="back" href="#/">‹ All shows</a><p>No performer by that name in the catalog yet.</p></div>`; return; }
  document.title = `${p.name} · Overture`;
  // Group by show: roles on stage, and recordings.
  const by = new Map();
  const g = (s, t) => by.get(s) || (by.set(s, { s, t, stage: [], recs: [] }), by.get(s));
  p.stage.forEach(x => g(x.s, x.t).stage.push(x));
  p.recs.forEach(x => g(x.s, x.t).recs.push(x));
  const rows = [...by.values()].sort((a, b) => b.recs.length + b.stage.length - a.recs.length - a.stage.length);
  view.innerHTML = `<div class="wrap page">
    <a class="back" href="#/">‹ All shows</a>
    <h2 class="title">${esc(p.name)}</h2>
    <p class="meta">${by.size} show${by.size === 1 ? "" : "s"} · ${p.stage.length} stage credit${p.stage.length === 1 ? "" : "s"} · on ${new Set(p.recs.map(r => r.r)).size} recording${p.recs.length === 1 ? "" : "s"}</p>
    ${p.wiki ? `<p class="tags" style="margin-top:12px"><a class="tag" href="${wikiUrl(p.wiki)}" target="_blank" rel="noopener">Wikipedia ›</a></p>` : ""}
    <div class="scroll" style="margin-top:22px"><table>
      <thead><tr><th>Show</th><th>On stage</th><th>On a recording</th></tr></thead>
      <tbody>${rows.map(r => `<tr>
        <td><a href="#/show/${enc(r.s)}">${esc(r.t)}</a></td>
        <td>${r.stage.length ? r.stage.map(x => `${esc(x.role)} <span class="muted">· ${esc(x.prod)}</span>`).join("<br>") : `<span class="norec">Not in Wikipedia's cast table</span>`}</td>
        <td>${r.recs.length ? r.recs.map(x => `<span class="onrec">♪</span> ${esc(x.rt)}${x.y ? ` <span class="muted">(${x.y})</span>` : ""} ${x.a || x.v ? `<a href="${esc(x.a || x.v)}" target="_blank" rel="noopener">Amazon ›</a>` : ""}`).join("<br>") : `<span class="norec">Not credited on any recording</span>`}</td>
      </tr>`).join("")}</tbody></table></div>
  </div>`;
  window.scrollTo(0, 0);
}

/* ---------- search ---------- */
let searchTimer;
async function search(q) {
  const box = $("#results");
  q = q.trim().toLowerCase();
  if (q.length < 2 || !DB) { box.hidden = true; return; }
  const shows = DB.shows.filter(s => s.t.toLowerCase().includes(q)).sort((a, b) => a.t.toLowerCase().indexOf(q) - b.t.toLowerCase().indexOf(q) || b.nr - a.nr).slice(0, 8);
  const comps = [...new Set(DB.shows.flatMap(s => s.c))].filter(c => c.toLowerCase().includes(q)).slice(0, 4);
  const people = (await loadPeople()).filter(p => p[1].toLowerCase().includes(q)).slice(0, 10);
  box.innerHTML = (shows.length ? `<h4>Shows</h4>${shows.map(s => `<a href="#/show/${enc(s.id)}">${esc(s.t)}<small>${s.y || ""} · ${s.nr} rec.</small></a>`).join("")}` : "")
    + (comps.length ? `<h4>Composers and writers</h4>${comps.map(c => `<a href="#/" data-filter="c" data-v="${esc(c)}">${esc(c)}<small>filter shows</small></a>`).join("")}` : "")
    + (people.length ? `<h4>Performers</h4>${people.map(p => `<a href="#/person/${enc(p[0])}">${esc(p[1])}<small>${p[4]} show${p[4] === 1 ? "" : "s"}${p[3] ? " · on recordings" : ""}</small></a>`).join("")}` : "")
    || `<h4>No matches</h4>`;
  box.hidden = false;
}

/* ---------- events ---------- */
function setFilter(k, v) {
  st.f[k] = v; st.tab = k; st.sel = null; save();
  if (location.hash !== "#/" && location.hash !== "") location.hash = "#/"; else renderBrowse();
}

document.addEventListener("click", e => {
  const t = e.target.closest("button, a");
  if (!t) return;
  if (t.dataset.filter) { e.preventDefault(); $("#results").hidden = true; $("#q").value = ""; setFilter(t.dataset.filter, t.dataset.v); return; }
  if (t.closest(".tabs") && t.dataset.k) { st.tab = t.dataset.k; save(); document.querySelectorAll(".tabs button").forEach(b => b.setAttribute("aria-selected", b === t)); renderChips(); return; }
  if (t.classList.contains("chip")) { const k = st.tab; st.f[k] = st.f[k] === t.dataset.v ? null : t.dataset.v; st.sel = null; save(); renderBrowse(); return; }
  if (t.dataset.clear) { st.f[t.dataset.clear] = null; save(); renderBrowse(); return; }
  if (t.id === "clr") { st.f = {}; st.amazon = false; save(); renderBrowse(); return; }
  if (t.id === "mode") { st.mode = st.mode === "grid" ? "carousel" : "grid"; save(); renderShelf(); t.textContent = st.mode === "grid" ? "Carousel" : "Grid"; t.classList.toggle("on", st.mode === "grid"); return; }
  if (t.id === "more") { st.limit += 120; renderShelf(); return; }
  if (t.id === "prev") return step(-1);
  if (t.id === "next") return step(1);
  if (t.id === "shownoms") { document.querySelectorAll("tr.nom").forEach(r => r.hidden = false); t.remove(); return; }
  if (t.classList.contains("cv") && t.dataset.id) {
    if (st.mode === "grid" && st.sel === t.dataset.id) { location.hash = `#/show/${enc(t.dataset.id)}`; return; }
    select(t.dataset.id, st.mode !== "grid");
    if (st.mode === "grid") $("#quick")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
});
document.addEventListener("change", e => {
  if (e.target.id === "sort") { st.sort = e.target.value; save(); renderBrowse(); }
  if (e.target.id === "amz") { st.amazon = e.target.checked; save(); renderBrowse(); }
});
document.addEventListener("input", e => {
  if (e.target.id === "chipfind") renderChips();
  if (e.target.id === "q") { clearTimeout(searchTimer); searchTimer = setTimeout(() => search(e.target.value), 120); }
});
document.addEventListener("keydown", e => {
  if (e.target.id === "track" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1); }
  if (e.key === "Escape") $("#results").hidden = true;
  if (e.target.id === "q" && e.key === "Enter") { const a = $("#results a"); if (a) a.click(); }
});
document.addEventListener("click", e => { if (!e.target.closest(".searchbox")) $("#results").hidden = true; }, true);
$("#results").addEventListener("click", e => { if (e.target.closest("a")) { $("#results").hidden = true; $("#q").value = ""; } });

/* ---------- routing and start ---------- */
function route() {
  const [, kind, id] = location.hash.match(/^#\/(show|person)\/(.+)$/) || [];
  if (kind === "show") return renderShow(decodeURIComponent(id));
  if (kind === "person") return renderPerson(decodeURIComponent(id));
  document.title = "Overture · Cast recordings";
  if (!DB) return;
  renderBrowse();
}
window.addEventListener("hashchange", route);

(async () => {
  try {
    DB = await getJSON("data/index.json");
  } catch {
    view.innerHTML = `<div class="empty wrap"><h2>The catalog is being collected</h2><p>The first data run reads thousands of Wikipedia articles and MusicBrainz albums, which takes a few hours. This page fills in automatically when it's done.</p></div>`;
    return;
  }
  const m = DB.meta;
  $("#stats").textContent = `${m.shows.toLocaleString()} shows · ${m.recordings.toLocaleString()} recordings · ${m.amazon.toLocaleString()} albums with an Amazon link · ${m.people.toLocaleString()} performers`;
  $("#built").textContent = `Catalog updated ${new Date(m.built).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}.`;
  route();
})();

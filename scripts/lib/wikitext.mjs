// Small, dependency-free wikitext helpers: just enough for infoboxes, cast tables and award tables.

/** Split on a delimiter that is not inside [[...]], {{...}} or <...>. */
export function splitTop(s, delim) {
  const out = [];
  let depthL = 0, depthT = 0, depthH = 0, cur = "";
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === "[[") { depthL++; cur += two; i++; continue; }
    if (two === "]]" && depthL) { depthL--; cur += two; i++; continue; }
    if (two === "{{") { depthT++; cur += two; i++; continue; }
    if (two === "}}" && depthT) { depthT--; cur += two; i++; continue; }
    if (s[i] === "<") depthH++;
    if (s[i] === ">" && depthH) depthH--;
    if (!depthL && !depthT && !depthH && s.startsWith(delim, i)) {
      out.push(cur); cur = ""; i += delim.length - 1; continue;
    }
    cur += s[i];
  }
  out.push(cur);
  return out;
}

/** Remove references, comments and files so later steps see only visible text. */
export function stripNoise(s) {
  return String(s)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*\/>/gi, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/\{\{\s*(efn|refn|sfn|r|cite[^|}]*)\b[\s\S]*?\}\}/gi, "")
    .replace(/\[\[(File|Image):[^\]]*(\[\[[^\]]*\]\][^\]]*)*\]\]/gi, "");
}

/** Replace the templates that carry visible text, drop the rest. */
function templates(s) {
  let prev;
  do {
    prev = s;
    s = s.replace(/\{\{([^{}]*)\}\}/g, (_, inner) => {
      const parts = inner.split("|").map(p => p.trim());
      const name = parts[0].toLowerCase();
      if (/^(won|win|yes)$/.test(name)) return "won";
      if (/^(nom|nominated)$/.test(name)) return "nominated";
      if (/^(n\/a|na|n\/a)$/.test(name)) return "";
      if (/^(sort|sortname)$/.test(name)) return name === "sortname" ? parts.slice(1, 3).join(" ") : (parts[2] ?? parts[1] ?? "");
      if (/^(small|nowrap|nobr|center|big|abbr|lang|transl|sup|sub|plainlist|ubl|unbulleted list|hlist|flatlist)$/.test(name)) {
        const vals = parts.slice(1).filter(p => !/^\w+\s*=/.test(p));
        return name === "lang" || name === "transl" ? (vals[1] ?? "") : vals.join("\n");
      }
      if (/^(br|break|-)$/.test(name)) return "\n";
      if (/^(ill|interlanguage link)$/.test(name)) return `[[${parts[1]}]]`;
      if (/^(dagger|double-dagger|\*)$/.test(name)) return "";
      return "";
    });
  } while (s !== prev && /\{\{/.test(s));
  return s;
}

/** Links found in a piece of wikitext: [{target, text}]. */
export function links(s) {
  const out = [];
  String(s).replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_, t, txt) => {
    t = t.trim();
    if (!/^(category|file|image|wikt|wiktionary|w|:)/i.test(t)) out.push({ target: t, text: (txt ?? t).trim() });
  });
  return out;
}

/** Visible plain text of a wikitext fragment, with line breaks kept as \n. */
export function plain(s) {
  let t = stripNoise(s);
  t = templates(t);
  t = t.replace(/<br\s*\/?>/gi, "\n")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, "$1")
    .replace(/\[https?:\/\/[^\]]*\]/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/'{2,}/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&ndash;/g, "–").replace(/&mdash;/g, "—");
  return t.split("\n").map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

/** Sections as [{path:["Casts","Broadway"], level, title, body}] (body excludes subsections). */
export function sections(text) {
  const re = /^(={2,6})\s*(.+?)\s*\1\s*$/gm;
  const heads = [];
  let m;
  while ((m = re.exec(text))) heads.push({ level: m[1].length, title: plain(m[2]), start: m.index, bodyStart: re.lastIndex });
  const out = [{ path: [], level: 1, title: "", body: text.slice(0, heads[0]?.start ?? text.length) }];
  const stack = [];
  heads.forEach((h, i) => {
    while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
    stack.push(h);
    out.push({ path: stack.map(x => x.title), level: h.level, title: h.title, body: text.slice(h.bodyStart, heads[i + 1]?.start ?? text.length) });
  });
  return out;
}

/** Parameters of the first template whose name matches re. */
export function template(text, re) {
  const start = text.search(re);
  if (start < 0) return null;
  let depth = 0, i = start;
  for (; i < text.length; i++) {
    if (text.startsWith("{{", i)) { depth++; i++; }
    else if (text.startsWith("}}", i)) { depth--; i++; if (!depth) break; }
  }
  const inner = text.slice(start + 2, i - 1);
  const parts = splitTop(inner, "|");
  const params = { _name: parts[0].trim() };
  parts.slice(1).forEach((p, n) => {
    const eq = p.indexOf("=");
    if (eq > 0 && !/[\[{]/.test(p.slice(0, eq))) params[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim();
    else params[n + 1] = p.trim();
  });
  return params;
}

/** Wikitables in a fragment, each as a grid: rows of {text, raw, header} with spans expanded. */
export function tables(text) {
  const out = [];
  const lines = text.split("\n");
  let depth = 0, cur = null;
  for (const line of lines) {
    const l = line.trim();
    if (l.startsWith("{|")) { depth++; if (depth === 1) cur = []; continue; }
    if (l.startsWith("|}")) { depth--; if (depth === 0 && cur) { out.push(cur); cur = null; } continue; }
    if (depth === 1 && cur) cur.push(line);
  }
  return out.map(gridOf);
}

function gridOf(lines) {
  // Collect raw rows of cells.
  const rows = [];
  let row = [];
  let lastCell = null;
  for (const line of lines) {
    const l = line.trim();
    if (l.startsWith("|-")) { if (row.length) rows.push(row); row = []; lastCell = null; continue; }
    if (l.startsWith("|+")) continue;
    if (l.startsWith("!") || l.startsWith("|")) {
      const header = l.startsWith("!");
      const body = l.slice(1);
      const pieces = splitTop(body, header ? "!!" : "||").flatMap(p => header ? splitTop(p, "||") : [p]);
      for (const p of pieces) {
        const bar = splitTop(p, "|");
        let attrs = "", content = p;
        if (bar.length > 1 && /^\s*([\w-]+\s*=\s*("[^"]*"|'[^']*'|[^\s|]+)\s*)+$/.test(bar[0])) {
          attrs = bar[0]; content = bar.slice(1).join("|");
        }
        const rs = +(attrs.match(/rowspan\s*=\s*"?(\d+)/i)?.[1] ?? 1);
        const cs = +(attrs.match(/colspan\s*=\s*"?(\d+)/i)?.[1] ?? 1);
        lastCell = { raw: content, header, rs, cs };
        row.push(lastCell);
      }
    } else if (lastCell) {
      lastCell.raw += "\n" + line; // continuation of a multi-line cell
    }
  }
  if (row.length) rows.push(row);

  // Expand spans into a rectangular grid.
  const grid = [];
  const carry = []; // carry[col] = {cell, left}
  rows.forEach((cells, r) => {
    const out = [];
    let c = 0, k = 0;
    const take = () => {
      while (carry[c] && carry[c].left > 0) { out[c] = carry[c].cell; carry[c].left--; c++; }
    };
    take();
    while (k < cells.length) {
      const cell = cells[k++];
      const v = { raw: cell.raw, text: plain(cell.raw), header: cell.header, links: links(stripNoise(cell.raw)) };
      for (let j = 0; j < cell.cs; j++) {
        out[c] = v;
        if (cell.rs > 1) carry[c] = { cell: v, left: cell.rs - 1 };
        c++;
      }
      take();
    }
    grid[r] = out;
  });
  return grid;
}

const NOT_A_NAME = /^(n\/?a|none|cut|tba|tbd|—|–|-|vacant|role cut|unknown|\?|did not appear|not in production|character cut)$/i;

/** People named in a cell: prefers link text, falls back to plain lines. */
export function namesIn(cell) {
  if (!cell) return [];
  const raw = stripNoise(cell.raw);
  const fromLinks = links(raw).filter(l => !/^(list of|.*\(musical\)$)/i.test(l.target));
  const lines = plain(raw).split(/\n|\s\/\s|;/).map(s => s.replace(/\(.*?\)/g, "").replace(/[*†‡§^]+/g, "").trim()).filter(Boolean);
  const names = [];
  for (const line of lines) {
    if (NOT_A_NAME.test(line) || line.length > 60 || /^\d+$/.test(line)) continue;
    const link = fromLinks.find(l => line.includes(l.text) || l.text.includes(line));
    names.push(link ? { name: link.text, wiki: link.target } : { name: line });
  }
  return names;
}

/** Split an infobox credit field ("[[A]] and [[B]]", "A<br>B") into names. */
export function creditNames(value) {
  if (!value) return [];
  const raw = stripNoise(value);
  const ls = links(raw);
  const text = plain(raw)
    .split(/\n|,|;|\s+&\s+|\s+and\s+/i)
    .map(s => s.replace(/\(.*?\)/g, "").replace(/^(music|lyrics|book|by)\s*(and lyrics)?\s*(by)?\s*:?/i, "").trim())
    .filter(s => s && s.length < 50 && !/:/.test(s) && !/^(various|see below|uncredited|additional|others?|various artists|traditional)$/i.test(s)
      && !/^(arranged|additional|orchestrat|adapted|based|original|new|music|lyrics|songs?|with|from|featuring)\b/i.test(s));
  return text.map(t => {
    const l = ls.find(x => x.text === t || x.target === t);
    return l ? { name: l.text, wiki: l.target } : { name: t };
  });
}

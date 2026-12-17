import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
export const SRC = path.join(ROOT, "data-src");
export const OUT = path.join(ROOT, "site", "data");

/** Lowercase, strip accents and punctuation: used to compare names and titles. */
export function norm(s) {
  return String(s ?? "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/&/g, " and ")
    .replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

export function slugify(s) {
  return norm(s).replace(/ /g, "-").slice(0, 80) || "x";
}

export function readJSON(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

export function writeJSON(file, data, pretty = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, pretty ? 1 : 0));
  fs.renameSync(tmp, file);
}

export function listJSON(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith(".json")).map(f => path.join(dir, f));
}

export const uniq = a => [...new Set(a.filter(Boolean))];
export const daysAgo = iso => iso ? (Date.now() - Date.parse(iso)) / 864e5 : Infinity;

/** Command-line options shared by every step: --limit N, --only "Title", --hours H */
export function opts(argv = process.argv.slice(2)) {
  const o = { limit: Infinity, only: null, hours: Infinity };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--limit") o.limit = +argv[++i];
    else if (argv[i] === "--only") o.only = argv[++i];
    else if (argv[i] === "--hours") o.hours = +argv[++i];
  }
  o.deadline = Date.now() + o.hours * 36e5;
  o.timeUp = () => Date.now() > o.deadline;
  return o;
}

export function log(...a) { console.log(new Date().toISOString().slice(11, 19), ...a); }

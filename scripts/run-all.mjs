// Runs every step within a time budget. Each step saves as it goes, so an interrupted run resumes next time.
// node scripts/run-all.mjs --hours 5 [--limit 20] [--only "Merrily"]
import { opts, log } from "./lib/util.mjs";
import { stats } from "./lib/http.mjs";
import { run as wiki } from "./01-wiki.mjs";
import { run as mb } from "./02-mb.mjs";
import { run as links } from "./03-links.mjs";
import { build } from "./04-build.mjs";

const o = opts();
const total = o.hours;
const started = Date.now();
const budget = share => ({ ...o, deadline: Math.min(o.deadline, Date.now() + share * total * 36e5), timeUp() { return Date.now() > this.deadline; } });

log("step 1: Wikipedia");
await wiki(budget(0.15));
log("step 2: MusicBrainz");
await mb(budget(0.75));
log("step 3: streaming links");
await links({ ...o, timeUp: () => Date.now() > o.deadline - 5 * 60e3 });
log("step 4: build site data");
const meta = build();
log(`finished in ${((Date.now() - started) / 6e4).toFixed(1)} min · ${stats.requests} requests · ${stats.failures} failures`, meta);

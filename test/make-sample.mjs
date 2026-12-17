// Writes an invented sample catalog into data-src so the site can be tried without network access.
// Run in a scratch copy of the repo: node test/make-sample.mjs && node scripts/04-build.mjs
import path from "node:path";
import { SRC, writeJSON } from "../scripts/lib/util.mjs";

const first = ["Ada", "Marco", "Lena", "June", "Priya", "Tom", "Rosa", "Eli", "Nadia", "Owen", "Iris", "Felix", "Hana", "Cole", "Vera", "Jude"];
const last = ["Fenwick", "Vitti", "Sto", "Park", "Lane", "Reyes", "Holt", "Marsh", "Quill", "Bray", "Okafor", "Lund", "Sato", "Pryor", "Vance", "Kerr"];
const words = ["Lamplighter", "Harbor Lights", "The Paper Moon Hotel", "Salt & Silver", "Velvet Avenue", "The Long Night of Marigold Finch", "Brass Hearts", "Cinder Row", "Northbound", "The Glass Orchard", "Fable of the Ferryman", "Sparrow", "Midnight at the Majestic", "The Clockmaker's Daughter", "Wildflower Junction", "Echo Park Serenade"];
const kinds = ["Original Broadway Cast Recording", "Original London Cast Recording", "Broadway Revival Cast Recording", "Studio Cast Recording", "Original Motion Picture Soundtrack"];
const genres = ["Rock", "Jukebox", "Sung-through", "Folk", "Comedy"];
const rnd = (a, i) => a[i % a.length];

words.forEach((t, i) => {
  const slug = t.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const person = k => `${rnd(first, i * 3 + k)} ${rnd(last, i * 5 + k * 7)}`;
  const casts = [["Broadway", 1960 + i * 4], ["West End", 1962 + i * 4], ["Broadway Revival", 2010 + i]].slice(0, 1 + (i % 3)).map(([p, y], j) => ({
    production: `${p} ${y}`, roles: ["Lead", "Rival", "Friend", "Narrator"].map((role, k) => ({ role, name: person(k + j * 4) })),
  }));
  writeJSON(path.join(SRC, "shows", slug + ".json"), {
    title: t, wiki: t + " (musical)", year: 1960 + i * 4, slug,
    cats: [`${1960 + i * 4} musicals`, i % 2 ? "Broadway musicals" : "West End musicals", `${rnd(genres, i)} musicals`, `Musicals set in ${rnd(["Paris", "Chicago", "London"], i)}`, `Musicals based on ${rnd(["novels", "films", "plays"], i)}`],
    tags: i % 2 ? ["Broadway"] : ["West End", "Broadway"],
    music: [{ name: person(20) }], lyrics: [{ name: person(i % 2 ? 20 : 21) }], book: [{ name: person(22) }],
    basis: "", productions: [], casts, poster: i % 3 ? null : `${t} poster.jpg`,
    awards: i % 4 === 0 ? [{ year: 1961 + i * 4, award: "Tony Award", category: "Best Musical", nominee: "", won: true, production: "Original Broadway production" }, { year: 1961 + i * 4, award: "Tony Award", category: "Best Actor in a Musical", nominee: person(0), won: false, production: "Original Broadway production" }] : [],
  });
  const hits = kinds.slice(0, 1 + (i % 5)).map((k, j) => ({ id: `${slug}-rg${j}`, title: `${t} (${k})`, date: String(1960 + i * 4 + j * 9), artist: "Original Cast" }));
  writeJSON(path.join(SRC, "mb-search", slug + ".json"), { show: slug, searched: new Date().toISOString(), hits });
  hits.forEach((h, j) => writeJSON(path.join(SRC, "recordings", h.id + ".json"), {
    ...h, kind: ["Broadway", "London / West End", "Broadway revival", "Studio cast", "Film / TV"][j], tracks: 18, barcodes: [],
    credits: [0, 1, 2, 3, 9].map((k, n) => ({ name: person(k + j * 4), n: 10 - n, roles: [] })), musicians: [],
    link: j % 2 ? null : { amazon: "https://music.amazon.com/albums/B000EXAMPLE", apple: null, checked: new Date().toISOString() },
    fetched: new Date().toISOString(),
  }));
});
console.log("sample written");

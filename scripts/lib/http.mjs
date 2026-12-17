// Polite HTTP: one queue per host with a minimum gap between requests, retries with backoff.
const UA = process.env.OVERTURE_UA ||
  "OvertureCastRecordings/1.0 (personal catalog; https://github.com/JonahAngell/overture)";

const GAPS = {
  "musicbrainz.org": 1100,      // MusicBrainz asks for at most 1 request per second
  "itunes.apple.com": 3200,     // Apple's search API allows roughly 20 per minute
  "api.song.link": 700,         // Odesli, with an API key
  "en.wikipedia.org": 120,
  "query.wikidata.org": 500,
};
const last = new Map();

async function waitTurn(host) {
  const gap = GAPS[host] ?? 300;
  const prev = last.get(host) ?? 0;
  const next = Math.max(Date.now(), prev + gap);
  last.set(host, next);
  const d = next - Date.now();
  if (d > 0) await new Promise(r => setTimeout(r, d));
}

export const stats = { requests: 0, failures: 0 };

export async function getJSON(url, { tries = 5, headers = {} } = {}) {
  const host = new URL(url).host;
  for (let attempt = 1; attempt <= tries; attempt++) {
    await waitTurn(host);
    stats.requests++;
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json", ...headers } });
      if (res.status === 404) return null;
      if (res.status === 429 || res.status === 503 || res.status >= 500) {
        const ra = +res.headers.get("retry-after") || 0;
        await new Promise(r => setTimeout(r, Math.max(ra * 1000, 2000 * attempt ** 2)));
        continue;
      }
      if (!res.ok) { stats.failures++; return { __error: res.status }; }
      const text = await res.text();
      try { return JSON.parse(text); } catch { return { __error: "bad-json" }; }
    } catch (e) {
      await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
  stats.failures++;
  return { __error: "gave-up" };
}

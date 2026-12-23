const { getStore } = require("@netlify/blobs");

function openStore(name) {
  const token = process.env.BLOBS_TOKEN;
  if (!token) throw new Error("Blobs token missing");
  return getStore({ name, siteID: process.env.BLOBS_SITE_ID || "a250b007-b0b4-47e9-b9ac-dd3f140c408c", token });
}
function json(status, body) {
  return { statusCode: status, headers: { "content-type": "application/json", "cache-control": "no-cache" }, body: JSON.stringify(body) };
}
function voterOk(v) { return /^[a-zA-Z0-9-]{8,80}$/.test(v || ""); }
function parseScore(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error("Pick a score.");
  const rounded = Math.round(n * 10) / 10;
  if (rounded < 0 || rounded > 10) throw new Error("Score is 0 to 10.");
  return rounded;
}

exports.handler = async (event) => {
  try {
    const bin = openStore("audience-votes");
    if (event.httpMethod === "GET" || event.httpMethod === "HEAD") {
      const voter = (event.queryStringParameters || {}).voter || "";
      const ids = String((event.queryStringParameters || {}).ids || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 80);
      const wanted = new Set(ids);
      const listed = await bin.list();
      const buckets = new Map();
      for (const blob of listed.blobs || []) {
        const [entryId, who] = String(blob.key).split(":");
        if (!wanted.has(entryId)) continue;
        const score = Number(await bin.get(blob.key));
        if (!Number.isFinite(score)) continue;
        const bag = buckets.get(entryId) || { sum: 0, n: 0, mine: null };
        bag.sum += score; bag.n += 1;
        if (voter && who === voter) bag.mine = Math.round(score * 10) / 10;
        buckets.set(entryId, bag);
      }
      const scores = {};
      for (const [id, bag] of buckets) scores[id] = { avg: Math.round((bag.sum / bag.n) * 10) / 10, votes: bag.n, mine: bag.mine };
      if (event.httpMethod === "HEAD") return { statusCode: 200, body: "" };
      return json(200, { scores });
    }
    if (event.httpMethod === "POST") {
      const body = JSON.parse(event.body || "{}");
      if (!voterOk(body.voter)) return json(400, { error: "Bad voter" });
      if (!voterOk(body.entryId)) return json(400, { error: "Bad fart" });
      const score = parseScore(body.score);
      await bin.set(`${body.entryId}:${body.voter}`, String(score));
      const listed = await bin.list({ prefix: `${body.entryId}:` });
      let sum = 0, n = 0;
      for (const blob of listed.blobs || []) {
        const v = Number(await bin.get(blob.key));
        if (Number.isFinite(v)) { sum += v; n += 1; }
      }
      return json(200, { score: { avg: n ? Math.round((sum / n) * 10) / 10 : score, votes: n || 1, mine: score } });
    }
    return json(405, { error: "Method not allowed" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Audience vote failed";
    const status = /Bad |Pick a score|Score is|Blobs token/.test(message) ? 400 : 500;
    return json(status, { error: message });
  }
};

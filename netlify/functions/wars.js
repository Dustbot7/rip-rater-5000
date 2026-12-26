const { connectLambda, getStore } = require("@netlify/blobs");
const ZONE = "America/Edmonton";

function store(name) {
  return getStore(name);
}

function json(status, body) {
  return { statusCode: status, headers: { "content-type": "application/json", "cache-control": "no-cache" }, body: JSON.stringify(body) };
}
function fnv(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function zoneParts(date = new Date()) {
  const bag = {};
  for (const p of new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(date)) bag[p.type] = p.value;
  return bag;
}
function mondayId(parts) {
  const wd = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  const shift = wd[parts.weekday.slice(0, 3)] ?? 0;
  const monday = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) - shift * 86400000);
  return `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, "0")}-${String(monday.getUTCDate()).padStart(2, "0")}`;
}
function addDays(id, days) {
  const [y, m, d] = id.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}
const SILENT = new Set([
  "de166621-43b1-45a8-9cae-48a1d764aeda",
  "8520c975-3e47-44f2-b889-d9c78581dcf3",
]);
function pickPair(entries, weekId, avoid) {
  const pool = entries.filter((e) => e.hasClip && e.id && e.verdict !== "Fake" && !SILENT.has(String(e.id)));
  const sorted = [...pool].sort((a, b) => fnv(`${weekId}:${a.id}`) - fnv(`${weekId}:${b.id}`) || String(a.id).localeCompare(String(b.id)));
  const chosen = [];
  for (const e of sorted) { if (avoid.includes(String(e.id))) continue; chosen.push(e); if (chosen.length === 2) break; }
  if (chosen.length < 2) for (const e of sorted) { if (chosen.some((c) => c.id === e.id)) continue; chosen.push(e); if (chosen.length === 2) break; }
  return chosen.map((e) => ({ id: String(e.id), title: String(e.title || "Untitled"), nick: String(e.nick || "Anonymous"), overall: String(e.overall ?? ""), hasClip: true }));
}
async function board() {
  const res = await fetch("https://rip-rater-5000.netlify.app/api/leaderboard", { cache: "no-store" });
  if (!res.ok) throw new Error("Leaderboard unavailable");
  const data = await res.json();
  return data.allTime || [];
}
async function tally(votes, weekId, voter) {
  const listed = await votes.list({ prefix: `${weekId}:` });
  const count = { a: 0, b: 0 };
  let myVote = null;
  for (const blob of listed.blobs || []) {
    const choice = await votes.get(blob.key);
    if (choice === "a" || choice === "b") count[choice] += 1;
    if (voter && blob.key === `${weekId}:${voter}` && (choice === "a" || choice === "b")) myVote = choice;
  }
  return { votes: count, myVote };
}
async function ensureWeek(cards, weekId, avoid) {
  const saved = await cards.get(weekId, { type: "json" });
  if (saved && saved.a && saved.b) {
    if (!SILENT.has(saved.a.id) && !SILENT.has(saved.b.id)) return saved;
    const entries = await board();
    const taken = new Set(avoid);
    const replace = (otherId) => {
      taken.add(otherId);
      const next = pickPair(entries, weekId, [...taken]);
      return next.find((f) => f.id !== otherId) || next[0] || null;
    };
    if (SILENT.has(saved.a.id)) {
      const next = replace(saved.b.id);
      if (next) saved.a = next;
    }
    if (SILENT.has(saved.b.id)) {
      const next = replace(saved.a.id);
      if (next) saved.b = next;
    }
    await cards.setJSON(weekId, saved);
    return saved;
  }
  const pair = pickPair(await board(), weekId, avoid);
  if (pair.length < 2) throw new Error("Not enough posted farts with audio yet.");
  const card = { a: pair[0], b: pair[1] };
  await cards.setJSON(weekId, card);
  return card;
}
async function weeksWonFor(cards, votes, entryId, weekId, phase) {
  if (!entryId) return 0;
  const listed = await cards.list();
  let n = 0;
  for (const blob of listed.blobs || []) {
    const closed = blob.key < weekId || (blob.key === weekId && phase === "results");
    if (!closed) continue;
    const card = await cards.get(blob.key, { type: "json" });
    if (!card) continue;
    const bag = (await tally(votes, blob.key, "")).votes;
    if (!bag.a && !bag.b) continue;
    if (bag.a === bag.b) continue;
    const winner = bag.a > bag.b ? card.a.id : card.b.id;
    if (winner === entryId) n += 1;
  }
  return n;
}
async function payload(voter) {
  const cards = store("war-cards");
  const votes = store("war-votes");
  const parts = zoneParts();
  const weekId = mondayId(parts);
  const lastId = addDays(weekId, -7);
  const phase = parts.weekday.startsWith("Sun") && Number(parts.hour) >= 20 ? "results" : "voting";
  const last = await ensureWeek(cards, lastId, []);
  const current = await ensureWeek(cards, weekId, [last.a.id, last.b.id]);
  const lastVotes = await tally(votes, lastId, "");
  const nowVotes = await tally(votes, weekId, voter);
  const leaderId = nowVotes.votes.a === nowVotes.votes.b ? null : nowVotes.votes.a > nowVotes.votes.b ? current.a.id : current.b.id;
  return {
    weekId, zone: ZONE, phase, a: current.a, b: current.b,
    votes: nowVotes.votes, myVote: nowVotes.myVote, winnerId: leaderId,
    weeksWon: await weeksWonFor(cards, votes, leaderId, weekId, phase),
    lastWeek: { weekId: lastId, a: last.a, b: last.b, votes: lastVotes.votes },
  };
}

exports.handler = async (event) => {
  connectLambda(event);
  try {
    if (event.httpMethod === "GET" || event.httpMethod === "HEAD") {
      const voter = (event.queryStringParameters || {}).voter || "";
      if (event.httpMethod === "HEAD") return { statusCode: 200, body: "" };
      return json(200, await payload(voter));
    }
    if (event.httpMethod === "POST") {
      const body = JSON.parse(event.body || "{}");
      if (!/^[a-zA-Z0-9-]{8,80}$/.test(body.voter || "")) return json(400, { error: "Bad voter" });
      if (body.choice !== "a" && body.choice !== "b") return json(400, { error: "Pick one of the two." });
      const parts = zoneParts();
      const currentId = mondayId(parts);
      if (body.weekId !== currentId) return json(400, { error: "That round is closed." });
      if (parts.weekday.startsWith("Sun") && Number(parts.hour) >= 20) return json(400, { error: "Voting closed for the week. Winner is up." });
      const votes = store("war-votes");
      const key = `${body.weekId}:${body.voter}`;
      if (await votes.get(key)) return json(400, { error: "You already voted this week." });
      await votes.set(key, body.choice);
      return json(200, await payload(body.voter));
    }
    return json(405, { error: "Method not allowed" });
  } catch (err) {
    return json(500, { error: err instanceof Error ? err.message : "Wars failed" });
  }
};

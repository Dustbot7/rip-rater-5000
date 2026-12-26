const { connectLambda, getStore } = require("@netlify/blobs");

const UPSTREAM = "https://6b04e8129d761f4b6af2f31c--rip-rater-5000.netlify.app";

exports.handler = async (event) => {
  const query = event.rawQuery ? `?${event.rawQuery}` : "";
  const res = await fetch(UPSTREAM + "/api/leaderboard" + query, { cache: "no-store" });
  const text = await res.text();
  const type = res.headers.get("content-type") || "application/json";
  if (!res.ok || !text.trim().startsWith("{")) {
    return { statusCode: res.status, headers: { "content-type": type, "cache-control": "no-cache" }, body: text };
  }
  let hidden = [];
  try {
    connectLambda(event);
    const ids = await getStore("hidden-posts").get("ids", { type: "json" });
    if (Array.isArray(ids)) hidden = ids;
  } catch {
    hidden = [];
  }
  const drop = new Set(hidden);
  let data;
  try { data = JSON.parse(text); }
  catch { return { statusCode: 200, headers: { "content-type": type, "cache-control": "no-cache" }, body: text }; }
  const keep = (list) => (Array.isArray(list) ? list.filter((e) => !e || !e.id || !drop.has(String(e.id))) : list);
  data.allTime = keep(data.allTime);
  data.week = keep(data.week);
  if (data.entry && data.entry.id && drop.has(String(data.entry.id))) data.entry = null;
  return { statusCode: 200, headers: { "content-type": "application/json", "cache-control": "no-cache" }, body: JSON.stringify(data) };
};

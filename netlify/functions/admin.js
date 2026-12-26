const { connectLambda, getStore } = require("@netlify/blobs");
const { createHmac, timingSafeEqual } = require("crypto");

const UPSTREAM = "https://6b04e8129d761f4b6af2f31c--rip-rater-5000.netlify.app";
const PASS = process.env.ADMIN_PASSWORD || "tootboss";

function json(status, body, extra) {
  return { statusCode: status, headers: { "content-type": "application/json", "cache-control": "no-cache", ...(extra || {}) }, body: JSON.stringify(body) };
}
function token() {
  return createHmac("sha256", "rip-rater-admin").update(PASS).digest("hex");
}
function same(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}
function authed(event) {
  const raw = (event.headers && (event.headers.cookie || event.headers.Cookie)) || "";
  const hit = raw.split(";").map((p) => p.trim()).find((p) => p.startsWith("rr_admin="));
  return same(hit ? hit.slice("rr_admin=".length) : "", token());
}
function cookie(value) {
  return value
    ? `rr_admin=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`
    : "rr_admin=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
}

exports.handler = async (event) => {
  try {
    connectLambda(event);
    const store = getStore("hidden-posts");
    const readIds = async () => {
      const ids = await store.get("ids", { type: "json" });
      return Array.isArray(ids) ? ids : [];
    };
    if (event.httpMethod === "GET") {
      if (!authed(event)) return json(401, { ok: false });
      const res = await fetch(UPSTREAM + "/api/leaderboard", { cache: "no-store" });
      const data = await res.json();
      const hidden = new Set(await readIds());
      const entries = (data.allTime || []).map((e) => ({
        id: String(e.id || ""),
        title: String(e.title || ""),
        nick: String(e.nick || ""),
        overall: e.overall ?? "",
        hidden: hidden.has(String(e.id || "")),
      }));
      return json(200, { ok: true, entries });
    }
    const body = JSON.parse(event.body || "{}");
    if (body.action === "login") {
      if (!same(body.password, PASS)) return json(401, { error: "Wrong password." });
      return json(200, { ok: true }, { "set-cookie": cookie(token()) });
    }
    if (body.action === "logout") return json(200, { ok: true }, { "set-cookie": cookie("") });
    if (!authed(event)) return json(401, { error: "Log in first." });
    if (body.action === "hide" || body.action === "restore") {
      const id = String(body.id || "");
      if (!/^[a-zA-Z0-9-]{8,80}$/.test(id)) return json(400, { error: "Bad post" });
      const ids = new Set(await readIds());
      if (body.action === "hide") ids.add(id);
      else ids.delete(id);
      await store.setJSON("ids", [...ids]);
      return json(200, { ok: true });
    }
    return json(400, { error: "Unknown action" });
  } catch (err) {
    return json(500, { error: err instanceof Error ? err.message : "Admin failed" });
  }
};

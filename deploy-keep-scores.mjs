// Publish the new page. Scores stay on the saved deploy and are read through proxy functions.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const SITE = "a250b007-b0b4-47e9-b9ac-dd3f140c408c";
const KEEP = "6b04e8129d761f4b6af2f31c";
const FN_NAMES = ["leaderboard", "clip", "review", "group", "wars", "audience"];
const exec = promisify(execFile);
const token = process.env.NETLIFY_AUTH_TOKEN || process.env.NETLIFY_TOKEN;
if (!token) { console.error("NO_TOKEN"); process.exit(1); }

const headers = { Authorization: `Bearer ${token}` };
async function api(path, opts = {}) {
  const res = await fetch("https://api.netlify.com/api/v1" + path, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} ${res.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
async function sha1(buf) {
  const dig = await crypto.subtle.digest("SHA-1", buf);
  return [...new Uint8Array(dig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256(buf) {
  const dig = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(dig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function findZip(dir, name) {
  const { readdir } = await import("node:fs/promises");
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = await findZip(p, name);
      if (hit) return hit;
    } else if (entry.name.endsWith(".zip") && (entry.name === `${name}.zip` || entry.name.startsWith(`${name}-`))) return p;
  }
  return null;
}

async function setEnv(account, key, value) {
  const body = JSON.stringify({ key, scopes: ["functions"], values: [{ context: "all", value }] });
  const opts = { method: "POST", headers: { "content-type": "application/json" }, body };
  try { await api(`/accounts/${account}/env`, opts); }
  catch { await api(`/accounts/${account}/env/${key}`, { ...opts, method: "PUT" }); }
}

const site = await api(`/sites/${SITE}`);
const account = site.account_id;
let blobsToken = token;
try {
  const made = await api(`/sites/${SITE}/blobs/token`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  if (made && (made.token || made.access_token)) blobsToken = made.token || made.access_token;
  else console.log("blobs token response had no token field");
} catch (err) {
  console.log("blobs token create failed, using auth token for the store");
}
await setEnv(account, "BLOBS_TOKEN", blobsToken);
await setEnv(account, "BLOBS_SITE_ID", SITE);
console.log("env set");

const fileList = await api(`/deploys/${KEEP}/files`);
const files = {};
for (const f of fileList) files[f.path] = f.sha;
for (const [path, disk] of [["/index.html", "index.html"], ["/app.js", "app.js"], ["/style.css", "style.css"], ["/_redirects", "_redirects"]]) {
  files[path] = await sha1(await readFile(disk));
}

await exec("npm", ["install", "--omit=dev"], { cwd: process.cwd() });
await exec("npx", ["--yes", "@netlify/zip-it-and-ship-it@14", "netlify/functions", "/tmp/fnzips"], { cwd: process.cwd() });
const functions = {};
const zips = {};
for (const name of FN_NAMES) {
  const hit = await findZip("/tmp/fnzips", name);
  if (!hit) throw new Error("No zip for " + name);
  const buf = await readFile(hit);
  functions[name] = await sha256(buf);
  zips[name] = buf;
}

const created = await api(`/sites/${SITE}/deploys`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ files, functions, draft: true }),
});
console.log("draft", created.id, "required", (created.required || []).length, "required_functions", (created.required_functions || []).length);

for (const hash of created.required || []) {
  const path = Object.keys(files).find((p) => files[p] === hash);
  if (!path) throw new Error("Unknown required file " + hash);
  const buf = await readFile(path.slice(1));
  const res = await fetch(`https://api.netlify.com/api/v1/deploys/${created.id}/files${path}`, {
    method: "PUT", headers: { ...headers, "content-type": "application/octet-stream" }, body: buf,
  });
  if (!res.ok) throw new Error(`upload ${path} ${res.status} ${(await res.text()).slice(0, 200)}`);
  console.log("uploaded", path);
}
for (const hash of created.required_functions || []) {
  const name = Object.keys(functions).find((n) => functions[n] === hash);
  if (!name) throw new Error("Unexpected function " + hash);
  const res = await fetch(`https://api.netlify.com/api/v1/deploys/${created.id}/functions/${name}?runtime=js`, {
    method: "PUT", headers: { ...headers, "content-type": "application/zip" }, body: zips[name],
  });
  if (!res.ok) throw new Error(`upload fn ${name} ${res.status} ${(await res.text()).slice(0, 200)}`);
  console.log("uploaded fn", name);
}

let ready;
for (let i = 0; i < 40; i++) {
  ready = await api(`/deploys/${created.id}`);
  console.log("state", ready.state);
  if (ready.state === "ready") break;
  if (ready.state === "error") throw new Error(ready.error_message || "draft error");
  await new Promise((r) => setTimeout(r, 3000));
}
const checkUrl = (ready.deploy_ssl_url || ready.ssl_url || `https://${created.id}--rip-rater-5000.netlify.app`).replace(/\/$/, "");
const live = await fetch(checkUrl + "/api/leaderboard");
const data = await live.json().catch(() => null);
const names = (data && data.allTime || []).map((e) => `${e.nick}|${e.title}`);
console.log("preview", live.status, (data && data.allTime || []).length, names.includes("Whitebread|Belt Sander Blast"));
if (!live.ok || !(data && data.allTime && data.allTime.length >= 20) || !names.includes("Whitebread|Belt Sander Blast")) {
  console.error("CHECK FAILED, not publishing");
  process.exit(3);
}
const wars = await fetch(checkUrl + "/api/wars?voter=preview-voter-1");
const warsBody = await wars.text();
console.log("wars", wars.status, warsBody.slice(0, 180));
if (!wars.ok) {
  console.error("WARS CHECK FAILED, not publishing");
  process.exit(4);
}
await api(`/sites/${SITE}/deploys/${created.id}/restore`, { method: "POST" });
console.log("PUBLISHED", created.id);

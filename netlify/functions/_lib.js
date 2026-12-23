const UPSTREAM = "https://6b04e8129d761f4b6af2f31c--rip-rater-5000.netlify.app";

exports.proxy = async function proxy(event, path) {
  const query = event.rawQuery ? `?${event.rawQuery}` : "";
  const headers = {};
  for (const [key, value] of Object.entries(event.headers || {})) {
    const low = key.toLowerCase();
    if (low === "host" || low === "content-length" || low === "connection") continue;
    headers[key] = value;
  }
  const init = { method: event.httpMethod, headers };
  if (event.httpMethod !== "GET" && event.httpMethod !== "HEAD" && event.body) {
    init.body = event.isBase64Encoded ? Buffer.from(event.body, "base64") : event.body;
  }
  const res = await fetch(UPSTREAM + path + query, init);
  const buf = Buffer.from(await res.arrayBuffer());
  const type = res.headers.get("content-type") || "application/octet-stream";
  const text = /json|text|javascript|xml|svg/.test(type);
  return {
    statusCode: res.status,
    headers: { "content-type": type, "cache-control": res.headers.get("cache-control") || "no-cache" },
    body: text ? buf.toString("utf8") : buf.toString("base64"),
    isBase64Encoded: !text,
  };
};

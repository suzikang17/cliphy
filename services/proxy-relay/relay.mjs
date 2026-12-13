// Cliphy proxy relay (ADR 0074). Cloudflare Workers cannot send a request
// through an HTTP proxy, so the Worker sends it here instead, and this
// forwards it through the residential proxy (Decodo) and streams back the
// answer. No dependencies: Node's own fetch uses HTTPS_PROXY when started
// with NODE_USE_ENV_PROXY=1.
//
// Env: RELAY_SECRET (required), HTTPS_PROXY / HTTP_PROXY (the proxy URL),
//      NODE_USE_ENV_PROXY=1, PORT (default 9020).
// Request: any method to /, with `x-relay-target: <url>` and
//          `x-relay-secret: <RELAY_SECRET>`. GET /health answers without them.
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";

const SECRET = process.env.RELAY_SECRET ?? "";
const PORT = Number(process.env.PORT ?? 9020);
if (SECRET.length < 16) {
  console.error("RELAY_SECRET must be set (16+ characters)");
  process.exit(1);
}

// Headers that describe this hop, not the request being relayed.
const DROP_REQUEST =
  /^(host|connection|content-length|transfer-encoding|x-relay-.*|cf-.*|x-forwarded-.*|x-real-ip|cdn-loop)$/i;
// fetch has already decoded the body, so its encoding and length no longer apply.
const DROP_RESPONSE = /^(connection|content-encoding|content-length|transfer-encoding)$/i;

function secretOk(given) {
  const a = Buffer.from(String(given ?? ""));
  const b = Buffer.from(SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" }).end('{"status":"ok"}');
    return;
  }
  if (!secretOk(req.headers["x-relay-secret"])) {
    res.writeHead(401).end("unauthorized");
    return;
  }
  let target;
  try {
    target = new URL(String(req.headers["x-relay-target"] ?? ""));
    if (target.protocol !== "https:" && target.protocol !== "http:") throw new Error();
  } catch {
    res.writeHead(400).end("x-relay-target must be an http(s) URL");
    return;
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (DROP_REQUEST.test(name) || name === "user-agent" || value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  // The caller's own User-Agent; the request's is the Worker naming itself to us.
  const userAgent = req.headers["x-relay-user-agent"];
  if (userAgent) headers.set("user-agent", String(userAgent));
  // Bodies here are small JSON; buffered so they go out with a length, not chunked.
  const chunks = [];
  if (req.method !== "GET" && req.method !== "HEAD") for await (const c of req) chunks.push(c);
  const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body,
      signal: AbortSignal.timeout(60_000),
    });
    const out = {};
    upstream.headers.forEach((value, name) => {
      if (!DROP_RESPONSE.test(name)) out[name] = value;
    });
    out["x-relay-final-url"] = upstream.url;
    res.writeHead(upstream.status, out);
    if (upstream.body) Readable.fromWeb(upstream.body).pipe(res);
    else res.end();
  } catch (err) {
    const cause = err?.cause?.code ?? err?.cause?.message ?? err?.message ?? String(err);
    console.error(`relay ${req.method} ${target.hostname}: ${cause}`);
    res
      .writeHead(502, { "x-relay-error": String(cause).slice(0, 200) })
      .end(`relay failed: ${cause}`);
  }
}).listen(PORT, "127.0.0.1", () => console.log(`proxy relay on 127.0.0.1:${PORT}`));

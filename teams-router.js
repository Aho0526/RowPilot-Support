import thinkHtml from "./private/think.html";

const SUPPORTED_LANGS = new Set(["en", "de", "fr", "es", "it", "zh", "ko"]);
const STATIC_ASSET_EXT_RE = /\.(?:css|js|mjs|json|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|mp4|webm|pdf|txt|xml|map)$/i;
const VIDEO_EXT_RE = /\.(?:mp4|webm|mov)$/i;
const R2_MEDIA_PATH_RE = /^\/KTHSRC\/\d{4}\/(?:Movies|pictures|kasuityou)\/.+/;

const MIME_BY_EXT = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".heic": "image/heic"
};

function guessMimeType(key) {
  const dot = key.lastIndexOf(".");
  if (dot === -1) return "application/octet-stream";
  return MIME_BY_EXT[key.slice(dot).toLowerCase()] || "application/octet-stream";
}

function buildR2Headers(obj, key) {
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", guessMimeType(key));
  }
  if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
  }
  headers.set("ETag", obj.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Access-Control-Allow-Origin", "*");
  return headers;
}

function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  if (ifNoneMatch.trim() === "*") return true;
  const cleanTarget = etag.replace(/^W\//, "");
  return ifNoneMatch.split(",").some((part) => part.trim().replace(/^W\//, "") === cleanTarget);
}

async function handleR2MediaRequest(request, env, ctx, url) {
  if (!env.MEDIA_BUCKET) {
    return new Response("R2 bucket not configured", { status: 503 });
  }
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "Range, If-None-Match, If-Modified-Since",
        "Accept-Ranges": "bytes"
      }
    });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  let key;
  try {
    key = decodeURIComponent(url.pathname.slice(1));
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  const rangeHeader = request.headers.get("range");
  const ifNoneMatch = request.headers.get("if-none-match");

  if (request.method === "HEAD") {
    const headObj = await env.MEDIA_BUCKET.head(key);
    if (!headObj) return new Response("Not Found", { status: 404 });
    const headers = buildR2Headers(headObj, key);
    if (rangeHeader && !rangeHeader.includes(",")) {
      const parsed = parseRange(rangeHeader, headObj.size);
      if (parsed.kind === "unsatisfiable") {
        headers.set("Content-Range", `bytes */${headObj.size}`);
        headers.set("Content-Length", "0");
        return new Response(null, { status: 416, headers });
      }
      if (parsed.kind === "ok") {
        headers.set("Content-Range", `bytes ${parsed.start}-${parsed.end}/${headObj.size}`);
        headers.set("Content-Length", String(parsed.end - parsed.start + 1));
        return new Response(null, { status: 206, headers });
      }
    }
    headers.set("Content-Length", String(headObj.size));
    return new Response(null, { status: 200, headers });
  }

  // Range 指定なしの通常 GET は Edge Cache を活用する
  if (!rangeHeader || rangeHeader.includes(",")) {
    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: "GET" });
    const cached = await cache.match(cacheKey);
    if (cached) {
      if (etagMatches(ifNoneMatch, cached.headers.get("ETag"))) {
        return new Response(null, { status: 304, headers: cached.headers });
      }
      return cached;
    }

    const obj = await env.MEDIA_BUCKET.get(key);
    if (!obj) return new Response("Not Found", { status: 404 });
    const headers = buildR2Headers(obj, key);
    headers.set("Content-Length", String(obj.size));

    if (etagMatches(ifNoneMatch, obj.httpEtag)) {
      await obj.body?.cancel().catch(() => {});
      return new Response(null, { status: 304, headers });
    }

    const response = new Response(obj.body, { status: 200, headers });
    if (obj.size <= 15 * 1024 * 1024 && ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
    }
    return response;
  }

  // 単一 Range リクエスト (動画ストリーミング等)
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2])) {
    const obj = await env.MEDIA_BUCKET.get(key);
    if (!obj) return new Response("Not Found", { status: 404 });
    const headers = buildR2Headers(obj, key);
    headers.set("Content-Length", String(obj.size));
    return new Response(obj.body, { status: 200, headers });
  }

  const [, startStr, endStr] = match;

  // suffix range (bytes=-500) は全体サイズを先に取得して計算する
  if (!startStr) {
    const headObj = await env.MEDIA_BUCKET.head(key);
    if (!headObj) return new Response("Not Found", { status: 404 });
    const parsed = parseRange(rangeHeader, headObj.size);
    if (parsed.kind !== "ok") {
      const headers = buildR2Headers(headObj, key);
      headers.set("Content-Range", `bytes */${headObj.size}`);
      headers.set("Content-Length", "0");
      return new Response(null, { status: 416, headers });
    }
    const chunkSize = parsed.end - parsed.start + 1;
    const obj = await env.MEDIA_BUCKET.get(key, {
      range: { offset: parsed.start, length: chunkSize }
    });
    if (!obj) return new Response("Not Found", { status: 404 });
    const headers = buildR2Headers(obj, key);
    headers.set("Content-Range", `bytes ${parsed.start}-${parsed.end}/${obj.size}`);
    headers.set("Content-Length", String(chunkSize));
    return new Response(obj.body, { status: 206, headers });
  }

  const start = Number(startStr);
  const endReq = endStr ? Number(endStr) : null;
  if (
    !Number.isSafeInteger(start) ||
    start < 0 ||
    (endReq !== null && (!Number.isSafeInteger(endReq) || start > endReq))
  ) {
    const headObj = await env.MEDIA_BUCKET.head(key);
    if (!headObj) return new Response("Not Found", { status: 404 });
    const headers = buildR2Headers(headObj, key);
    headers.set("Content-Range", `bytes */${headObj.size}`);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }

  const r2Range = endReq !== null
    ? { offset: start, length: endReq - start + 1 }
    : { offset: start };

  let obj;
  try {
    obj = await env.MEDIA_BUCKET.get(key, { range: r2Range });
  } catch {
    obj = null;
  }

  if (!obj) {
    const headObj = await env.MEDIA_BUCKET.head(key);
    if (!headObj) return new Response("Not Found", { status: 404 });
    const headers = buildR2Headers(headObj, key);
    headers.set("Content-Range", `bytes */${headObj.size}`);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }

  if (obj.size === 0 || start >= obj.size) {
    await obj.body?.cancel().catch(() => {});
    const headers = buildR2Headers(obj, key);
    headers.set("Content-Range", `bytes */${obj.size}`);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }

  const actualEnd = endReq !== null ? Math.min(endReq, obj.size - 1) : obj.size - 1;
  const chunkSize = actualEnd - start + 1;
  const headers = buildR2Headers(obj, key);
  headers.set("Content-Range", `bytes ${start}-${actualEnd}/${obj.size}`);
  headers.set("Content-Length", String(chunkSize));
  return new Response(obj.body, { status: 206, headers });
}

function parseRange(rangeHeader, totalSize) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return { kind: "invalid" };

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return { kind: "invalid" };

  let start;
  let end;
  if (!startStr) {
    const suffixLength = Number(endStr);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return { kind: "invalid" };
    start = Math.max(0, totalSize - suffixLength);
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    end = endStr ? Number(endStr) : totalSize - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return { kind: "invalid" };
    end = Math.min(end, totalSize - 1);
  }

  if (totalSize === 0 || start < 0 || start >= totalSize || start > end) {
    return { kind: "unsatisfiable" };
  }
  return { kind: "ok", start, end };
}

function sliceStream(stream, start, end) {
  const reader = stream.getReader();
  let offset = 0;

  return new ReadableStream({
    async pull(controller) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        const chunkStart = offset;
        const chunkEnd = offset + value.byteLength - 1;
        offset += value.byteLength;

        if (chunkEnd < start) {
          continue;
        }

        const sliceFrom = Math.max(0, start - chunkStart);
        const sliceTo = Math.min(value.byteLength, end - chunkStart + 1);
        if (sliceFrom < sliceTo) {
          controller.enqueue(value.subarray(sliceFrom, sliceTo));
        }

        if (chunkEnd >= end) {
          await reader.cancel().catch(() => {});
          controller.close();
          return;
        }
        return;
      }
    },
    cancel(reason) {
      return reader.cancel(reason).catch(() => {});
    }
  });
}

async function handleVideoRequest(request, env, url) {
  const assetReq = new Request(url.toString(), {
    method: "GET",
    headers: { "Accept-Encoding": "identity" }
  });
  const assetRes = await env.ASSETS.fetch(assetReq);

  if (assetRes.status === 206 || !assetRes.ok) {
    return assetRes;
  }

  const headers = new Headers(assetRes.headers);
  headers.set("Accept-Ranges", "bytes");

  const rangeHeader = request.headers.get("range");
  if (!rangeHeader) {
    if (request.method === "HEAD") {
      await assetRes.body?.cancel().catch(() => {});
      return new Response(null, { status: 200, headers });
    }
    return new Response(assetRes.body, { status: 200, headers });
  }

  // 複数レンジ指定は 200 OK で全量返却にフォールバックする
  if (rangeHeader.includes(",")) {
    if (request.method === "HEAD") {
      await assetRes.body?.cancel().catch(() => {});
      return new Response(null, { status: 200, headers });
    }
    return new Response(assetRes.body, { status: 200, headers });
  }

  let totalSize = Number(assetRes.headers.get("Content-Length"));
  let buffered = null;
  if (!Number.isSafeInteger(totalSize) || totalSize <= 0) {
    buffered = await assetRes.arrayBuffer();
    totalSize = buffered.byteLength;
  }

  const parsed = parseRange(rangeHeader, totalSize);
  if (parsed.kind === "invalid") {
    if (request.method === "HEAD") {
      if (!buffered) await assetRes.body?.cancel().catch(() => {});
      return new Response(null, { status: 200, headers });
    }
    return new Response(buffered ?? assetRes.body, { status: 200, headers });
  }
  if (parsed.kind === "unsatisfiable") {
    if (!buffered) await assetRes.body?.cancel().catch(() => {});
    const errHeaders = new Headers(headers);
    errHeaders.set("Content-Range", `bytes */${totalSize}`);
    errHeaders.set("Content-Length", "0");
    return new Response(null, { status: 416, headers: errHeaders });
  }

  const { start, end } = parsed;
  const chunkSize = end - start + 1;
  headers.set("Content-Range", `bytes ${start}-${end}/${totalSize}`);
  headers.set("Content-Length", String(chunkSize));

  if (request.method === "HEAD") {
    if (!buffered) await assetRes.body?.cancel().catch(() => {});
    return new Response(null, { status: 206, headers });
  }

  const body = buffered
    ? buffered.slice(start, end + 1)
    : sliceStream(assetRes.body, start, end);

  return new Response(body, { status: 206, headers });
}

function isTeamsSpaRoute(pathname) {
  if (STATIC_ASSET_EXT_RE.test(pathname)) return false;
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 1 && (parts[0] === "teams" || parts[0] === "teams-portal")) {
    return true;
  }
  if (parts.length === 2 && parts[0] === "teams") {
    return true;
  }
  if ((parts.length === 2 || parts.length === 3) && SUPPORTED_LANGS.has(parts[0]) && parts[1] === "teams") {
    return true;
  }
  return false;
}

async function handleWebApiProxy(request, env, url) {
  if (request.method !== "OPTIONS" && request.headers.get("X-RowPilot-Web") !== "1") {
    return new Response(JSON.stringify({ error: "Invalid web API request" }), {
      status: 403,
      headers: { "Content-Type": "application/json" }
    });
  }
  const strippedPath = url.pathname.slice("/web-api".length) || "/";
  const headers = new Headers(request.headers);
  headers.set("X-RowPilot-Proxy-Prefix", "/web-api");

  if (env.API && typeof env.API.fetch === "function") {
    const targetUrl = new URL(strippedPath + url.search, url.origin);
    const forwardInit = {
      method: request.method,
      headers,
      redirect: "manual"
    };
    if (request.cf && typeof request.cf === "object") {
      forwardInit.cf = request.cf;
    }
    if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
      forwardInit.body = request.body;
      forwardInit.duplex = "half";
    }
    const forwarded = new Request(targetUrl.toString(), forwardInit);
    if (request.cf && typeof request.cf === "object" && !forwarded.cf) {
      Object.defineProperty(forwarded, "cf", { value: request.cf, configurable: true });
    }
    return env.API.fetch(forwarded);
  }
  const fallbackBase = env.API_FALLBACK_ORIGIN || "https://rowpilot-api.rowpilot-jp.workers.dev";
  const targetUrl = new URL(strippedPath + url.search, fallbackBase);
  headers.delete("host");
  const init = {
    method: request.method,
    headers,
    redirect: "manual"
  };
  if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
    init.body = request.body;
    init.duplex = "half";
  }
  return fetch(targetUrl.toString(), init);
}


// ---- /think のパスワード保護 ----
const THINK_COOKIE = "think_session";
const THINK_SESSION_SEC = 60 * 60 * 24 * 7;
const enc = new TextEncoder();

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function makeThinkToken(env) {
  const exp = Math.floor(Date.now() / 1000) + THINK_SESSION_SEC;
  return `${exp}.${await hmacHex(env.THINK_PASSWORD, `think:${exp}`)}`;
}

async function verifyThinkToken(env, token) {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, await hmacHex(env.THINK_PASSWORD, `think:${exp}`));
}

function getCookie(request, name) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? m[1] : "";
}

const THINK_SECURE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, private",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer"
};

function thinkLoginPage(error) {
  const html = `<!DOCTYPE html>
<html lang="ja"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow, noarchive">
<title>Think</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090f;color:#f0f2f8;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans",sans-serif}
form{width:min(320px,86vw);display:flex;flex-direction:column;gap:12px}
input,button{font:inherit;padding:12px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:inherit}
button{background:#3a8aff;border-color:#3a8aff;cursor:pointer;font-weight:600}
p{margin:0;color:#ff8a8a;font-size:.85rem;min-height:1.2em}
</style></head><body>
<form method="POST" action="/think">
<input type="password" name="password" placeholder="Password" autocomplete="current-password" autofocus required>
<button type="submit">Enter</button>
<p>${error ? "パスワードが違います" : ""}</p>
</form></body></html>`;
  return new Response(html, { status: error ? 401 : 200, headers: THINK_SECURE_HEADERS });
}

async function handleThink(request, env, url) {
  // ローカル開発専用。.dev.vars に THINK_DEV_BYPASS=1 がある場合のみ認証を飛ばす。
  // .dev.vars はデプロイされないため、本番では常に無効
  if (env.THINK_DEV_BYPASS === "1" && (url.pathname === "/think" || url.pathname === "/think/")) {
    return new Response(thinkHtml, { status: 200, headers: THINK_SECURE_HEADERS });
  }
  if (!env.THINK_PASSWORD) {
    return new Response("Not configured", { status: 503, headers: THINK_SECURE_HEADERS });
  }
  if (url.pathname !== "/think" && url.pathname !== "/think/") {
    return new Response("Not found", { status: 404, headers: THINK_SECURE_HEADERS });
  }

  if (request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const input = String(form?.get("password") || "");
    // 長さに依存しない比較のため、両方をHMACにしてから比較する
    // THINK_PASSWORD はカンマ区切りで複数指定できる
    const a = await hmacHex("think-cmp", input);
    let ok = false;
    for (const pw of env.THINK_PASSWORD.split(",").map((v) => v.trim()).filter(Boolean)) {
      if (safeEqual(a, await hmacHex("think-cmp", pw))) ok = true;
    }
    if (!ok) {
      await new Promise((r) => setTimeout(r, 800));
      return thinkLoginPage(true);
    }
    const headers = new Headers({ Location: "/think/", ...THINK_SECURE_HEADERS });
    headers.append("Set-Cookie", `${THINK_COOKIE}=${await makeThinkToken(env)}; Max-Age=${THINK_SESSION_SEC}; Path=/think; HttpOnly; Secure; SameSite=Strict`);
    return new Response(null, { status: 303, headers });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: THINK_SECURE_HEADERS });
  }
  if (await verifyThinkToken(env, getCookie(request, THINK_COOKIE))) {
    // 1回表示したらセッションを破棄する。リロードするとログイン画面に戻る
    const headers = new Headers(THINK_SECURE_HEADERS);
    headers.append("Set-Cookie", `${THINK_COOKIE}=; Max-Age=0; Path=/think; HttpOnly; Secure; SameSite=Strict`);
    return new Response(request.method === "HEAD" ? null : thinkHtml, { status: 200, headers });
  }
  return thinkLoginPage(false);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/web-api/")) {
      return handleWebApiProxy(request, env, url);
    }
    if (url.pathname === "/think" || url.pathname.startsWith("/think/")) {
      return handleThink(request, env, url);
    }
    if (url.pathname === "/KTHSRC" || url.pathname === "/KTHSRC/") {
      return Response.redirect(`${url.origin}/KTHSRC/2026/${url.search}`, 302);
    }
    if (url.pathname === "/kthsrc" || url.pathname === "/kthsrc/") {
      return Response.redirect(`${url.origin}/KTHSRC/2026/${url.search}`, 301);
    }
    if (url.pathname.startsWith("/kthsrc/")) {
      return Response.redirect(`${url.origin}/KTHSRC/${url.pathname.slice("/kthsrc/".length)}${url.search}`, 301);
    }
    if (url.pathname === "/2027KTHSRC" || url.pathname === "/2027KTHSRC/") {
      return Response.redirect(`${url.origin}/KTHSRC/2026/${url.search}`, 301);
    }
    if (url.pathname.startsWith("/2027KTHSRC/")) {
      return Response.redirect(`${url.origin}/KTHSRC/2026/${url.pathname.slice("/2027KTHSRC/".length)}${url.search}`, 301);
    }
    if (R2_MEDIA_PATH_RE.test(url.pathname)) {
      return handleR2MediaRequest(request, env, ctx, url);
    }
    if ((request.method === "GET" || request.method === "HEAD") && VIDEO_EXT_RE.test(url.pathname)) {
      return handleVideoRequest(request, env, url);
    }
    if (isTeamsSpaRoute(url.pathname)) {
      const target = new URL("/teams/", url.origin);
      const assetRes = await env.ASSETS.fetch(target);
      const headers = new Headers(assetRes.headers);
      headers.set("Cache-Control", "public, max-age=0, must-revalidate");
      headers.set("Referrer-Policy", "no-referrer");
      headers.set("X-Frame-Options", "DENY");
      return new Response(assetRes.body, {
        status: 200,
        headers
      });
    }
    return env.ASSETS.fetch(request);
  }
};

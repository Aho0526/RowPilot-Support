import thinkHtml from "./private/think.html";

const SUPPORTED_LANGS = new Set(["en", "de", "fr", "es", "it", "zh", "ko"]);
const STATIC_ASSET_EXT_RE = /\.(?:css|js|mjs|json|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|mp4|webm|pdf|txt|xml|map)$/i;
const VIDEO_EXT_RE = /\.(?:mp4|webm|mov)$/i;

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
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/think" || url.pathname.startsWith("/think/")) {
      return handleThink(request, env, url);
    }
    if ((request.method === "GET" || request.method === "HEAD") && VIDEO_EXT_RE.test(url.pathname)) {
      return handleVideoRequest(request, env, url);
    }
    if (isTeamsSpaRoute(url.pathname)) {
      const target = new URL("/teams/", url.origin);
      const assetRes = await env.ASSETS.fetch(target);
      const headers = new Headers(assetRes.headers);
      headers.set("Cache-Control", "public, max-age=0, must-revalidate");
      return new Response(assetRes.body, {
        status: 200,
        headers
      });
    }
    return env.ASSETS.fetch(request);
  }
};

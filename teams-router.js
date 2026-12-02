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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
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

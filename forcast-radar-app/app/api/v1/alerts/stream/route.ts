import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CANDIDATE_UPSTREAM_URLS: readonly string[] = Object.freeze(
  [
    process.env.INTERNAL_ALERTS_API_URL
      ? `${process.env.INTERNAL_ALERTS_API_URL.replace(/\/$/, "")}/api/v1/alerts/stream`
      : null,
    process.env.FASTAPI_INTERNAL_URL
      ? `${process.env.FASTAPI_INTERNAL_URL.replace(/\/$/, "")}/api/v1/alerts/stream`
      : null,
    "http://forrad-alerts:8000/api/v1/alerts/stream",
    "http://forrad_alerts_api:8000/api/v1/alerts/stream",
    "http://127.0.0.1:8000/api/v1/alerts/stream",
    "http://127.0.0.1:5000/api/v1/alerts/stream",
  ].filter((url): url is string => Boolean(url))
);

const BFF_SSE_HEADERS: Record<string, string> = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  "X-Accel-Buffering": "no",
  "Priority": "u=0, i",
};

function buildUpstreamHeaders(req: NextRequest): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "text/event-stream",
    "Cache-Control": "no-cache",
  };
  const lastEventId = req.headers.get("last-event-id");
  if (lastEventId) {
    headers["Last-Event-ID"] = lastEventId;
  }
  return headers;
}

export async function GET(req: NextRequest): Promise<Response> {
  const abortController = new AbortController();
  req.signal.addEventListener("abort", () => {
    abortController.abort();
  });

  const requestHeaders = buildUpstreamHeaders(req);

  for (const upstreamUrl of CANDIDATE_UPSTREAM_URLS) {
    try {
      const res = await fetch(upstreamUrl, {
        method: "GET",
        headers: requestHeaders,
        cache: "no-store",
        signal: abortController.signal,
      });

      if (res.ok && res.body) {
        return new Response(res.body, {
          status: 200,
          headers: BFF_SSE_HEADERS,
        });
      }
    } catch {
      continue;
    }
  }

  return new Response(
    'event: error\ndata: {"error": "Upstream FastAPI SSE backplane unreachable"}\n\n',
    {
      status: 502,
      headers: BFF_SSE_HEADERS,
    }
  );
}

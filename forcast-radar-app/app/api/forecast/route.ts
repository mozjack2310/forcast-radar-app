import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limiter";

export const dynamic = "force-dynamic";

const DEFAULT_KBHM_LAT = "33.5186";
const DEFAULT_KBHM_LON = "-86.8104";

// Strict validation: Must be a finite number within global geographic boundaries
const isValidCoordinate = (val: string | null, isLat: boolean): boolean => {
  if (!val || val.trim() === "") return false;
  const num = Number(val);
  if (!Number.isFinite(num)) return false;

  return isLat ? num >= -90 && num <= 90 : num >= -180 && num <= 180;
};

export async function GET(request: Request) {
  try {
    const ip = request.headers.get("x-forwarded-for") || "anonymous";
    const rateLimit = await checkRateLimit(ip, 20, 60);

    if (!rateLimit.success) {
      console.warn(`[Rate Limit Exceeded] IP: ${ip} on /api/forecast`);
      return NextResponse.json(
        { error: "Too many forecast requests. Please wait a moment." },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(request.url);
    const rawLat = searchParams.get("lat");
    const rawLon = searchParams.get("lon");

    // Apply canonical KBHM Birmingham defaults ONLY when both query params are omitted
    const bothOmitted = rawLat === null && rawLon === null;
    const lat = bothOmitted ? DEFAULT_KBHM_LAT : rawLat;
    const lon = bothOmitted ? DEFAULT_KBHM_LON : rawLon;

    // 1. STRICT INPUT VALIDATION (The Bouncer)
    if (!isValidCoordinate(lat, true) || !isValidCoordinate(lon, false)) {
      return NextResponse.json(
        { error: "Invalid or missing coordinates provided." },
        { status: 400 }
      );
    }

    const baseUrl = process.env.INTERNAL_NOMADS_DAEMON_URL;
    if (!baseUrl) {
      console.error(
        "CRITICAL: Missing INTERNAL_NOMADS_DAEMON_URL in environment."
      );
      return NextResponse.json(
        { error: "Internal Gateway Configuration Error" },
        { status: 500 }
      );
    }

    // 2. SAFE URL CONSTRUCTION WITH SOCKET TIMEOUT GUARD
    const targetUrl = new URL(`${baseUrl}/api/forecast`);
    targetUrl.searchParams.append("lat", lat as string);
    targetUrl.searchParams.append("lon", lon as string);

    const res = await fetch(targetUrl.toString(), {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      console.error(`Backend daemon responded with status: ${res.status}`);
      throw new Error("Upstream service failure");
    }

    const data = await res.json();
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    console.error("Forecast Bridge Error:", error);
    return NextResponse.json(
      { error: "Failed to communicate with telemetry daemon." },
      { status: 502 }
    );
  }
}

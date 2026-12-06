import { NextResponse } from "next/server";
import { createClient } from "redis";

export const dynamic = "force-dynamic";

function safeJsonParse(raw: string | null): unknown {
  if (!raw || raw === "None") {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export async function GET() {
  // CWE-489 Guard: Block unauthenticated debug route in production builds
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { status: "error", message: "Debug endpoint disabled in production" },
      { status: 403 }
    );
  }

  const redisHost = process.env.REDIS_HOST || process.env.REDIS_IP || "127.0.0.1";
  const redisPort = process.env.REDIS_PORT || "6379";
  const redisPassword = process.env.REDIS_PASSWORD || "";
  const redisUser = process.env.REDIS_USER || "";

  const authSegment = redisPassword
    ? `${encodeURIComponent(redisUser)}:${encodeURIComponent(redisPassword)}@`
    : "";
  const redisUrl = `redis://${authSegment}${redisHost}:${redisPort}`;

  const client = createClient({
    url: redisUrl,
    socket: {
      connectTimeout: 3000,
    },
  });

  client.on("error", (err) => console.error("[Redis Debug Route Error]:", err));

  try {
    await client.connect();

    const [v2Telemetry, v2Alerts, v2AlertsHash, legacyMeteo, legacyForecast] =
      await Promise.all([
        client.get("forrad:telemetry:current"),
        client.get("forrad:alerts:active"),
        client.get("forrad:alerts:hash"),
        client.get("open_meteo_bridge_data"),
        client.get("nws_current_forecast"),
      ]);

    return NextResponse.json({
      status: "success",
      cache: {
        v2_telemetry_current: safeJsonParse(v2Telemetry),
        v2_alerts_active: safeJsonParse(v2Alerts),
        v2_alerts_sha256: v2AlertsHash,
        legacy_open_meteo: safeJsonParse(legacyMeteo),
        legacy_nws_forecast: safeJsonParse(legacyForecast),
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[Debug Route Exception]:", error);
    return NextResponse.json(
      { status: "error", message: "Failed to query Redis cache" },
      { status: 500 }
    );
  } finally {
    // CWE-400 Guard: Always close the TCP socket on both success and exception paths
    if (client.isOpen) {
      await client.quit().catch(() => client.disconnect());
    }
  }
}

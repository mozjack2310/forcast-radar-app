import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limiter";
import type { ForRadForecastPeriod } from "@/lib/types";

export const dynamic = "force-dynamic";

const NWS_BMX_FORECAST_URL =
  "https://api.weather.gov/gridpoints/BMX/62,86/forecast";
const OPEN_METEO_DAILY_URL =
  "https://api.open-meteo.com/v1/forecast?latitude=33.5186&longitude=-86.8104&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FChicago";

const CACHE_TTL_MS = 900_000; // 15 minutes
const MAX_STALE_IF_ERROR_MS = 3_600_000; // 60 minutes RFC 5861 cap

interface OutlookCacheEntry {
  periods: ForRadForecastPeriod[];
  source: string;
  cachedAtMs: number;
}

let outlookCache: OutlookCacheEntry | null = null;

function mapWmoCodeToForecast(code: number): string {
  if (code === 0) return "Clear Sky";
  if (code <= 3) return "Partly Cloudy";
  if (code === 45 || code === 48) return "Foggy";
  if (code >= 51 && code <= 67) return "Rain Showers";
  if (code >= 71 && code <= 77) return "Snow Showers";
  if (code >= 80 && code <= 82) return "Heavy Showers";
  if (code >= 95) return "Thunderstorms";
  return "Variable Clouds";
}

function buildOpenMeteoFallbackPeriods(raw: Record<string, unknown>): ForRadForecastPeriod[] {
  const daily = raw.daily as Record<string, unknown[]> | undefined;
  if (!daily || !Array.isArray(daily.time)) {
    return [];
  }

  const dates = daily.time as string[];
  const maxTemps = (daily.temperature_2m_max as number[]) || [];
  const minTemps = (daily.temperature_2m_min as number[]) || [];
  const precipProbs = (daily.precipitation_probability_max as number[]) || [];
  const windSpeeds = (daily.wind_speed_10m_max as number[]) || [];
  const weatherCodes = (daily.weather_code as number[]) || [];

  return dates.slice(0, 7).map((isoDate, idx) => {
    const dt = new Date(`${isoDate}T12:00:00`);
    const dayName =
      idx === 0
        ? "Today"
        : dt.toLocaleDateString("en-US", { weekday: "long" });
    const high = Math.round(maxTemps[idx] ?? 70);
    const low = Math.round(minTemps[idx] ?? 50);
    const wind = Math.round(windSpeeds[idx] ?? 5);
    const pop = Math.round(precipProbs[idx] ?? 0);
    const summary = mapWmoCodeToForecast(Number(weatherCodes[idx] ?? 2));

    return {
      number: idx + 1,
      name: dayName,
      startTime: `${isoDate}T06:00:00-06:00`,
      endTime: `${isoDate}T18:00:00-06:00`,
      isDaytime: true,
      temperature: high,
      temperatureUnit: "F",
      windSpeed: `${wind} mph`,
      windDirection: "VAR",
      icon: "",
      shortForecast: summary,
      detailedForecast: `${summary} with a high near ${high}F and low near ${low}F. Max winds around ${wind} mph.`,
      probabilityOfPrecipitation: { value: pop },
    };
  });
}

async function fetchNwsBmxPeriods(): Promise<ForRadForecastPeriod[]> {
  const res = await fetch(NWS_BMX_FORECAST_URL, {
    headers: {
      "User-Agent": "ForRad-Weather-App/2.1 (ops@forradwx.app)",
      Accept: "application/geo+json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });

  if (!res.ok) {
    throw new Error(`NWS BMX responded with HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    properties?: { periods?: ForRadForecastPeriod[] };
  };
  const periods = json.properties?.periods;
  if (!Array.isArray(periods) || periods.length === 0) {
    throw new Error("NWS BMX returned empty forecast periods");
  }
  return periods;
}

async function fetchOpenMeteoFallback(): Promise<ForRadForecastPeriod[]> {
  const res = await fetch(OPEN_METEO_DAILY_URL, {
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) {
    throw new Error(`Open-Meteo daily responded with HTTP ${res.status}`);
  }
  const json = (await res.json()) as Record<string, unknown>;
  const periods = buildOpenMeteoFallbackPeriods(json);
  if (periods.length === 0) {
    throw new Error("Open-Meteo daily returned empty periods");
  }
  return periods;
}

export async function GET(request: Request) {
  const ip = request.headers.get("x-forwarded-for") || "anonymous";
  const rateLimit = await checkRateLimit(ip, 20, 60);

  if (!rateLimit.success) {
    return NextResponse.json(
      { error: "Too many outlook requests. Please wait a moment." },
      { status: 429 }
    );
  }

  const now = Date.now();
  if (outlookCache && now - outlookCache.cachedAtMs < CACHE_TTL_MS) {
    return NextResponse.json(
      {
        source: outlookCache.source,
        periods: outlookCache.periods,
        cachedAt: new Date(outlookCache.cachedAtMs).toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store",
          "X-ForRad-Outlook-Source": `${outlookCache.source}-CACHE`,
        },
      }
    );
  }

  try {
    const periods = await fetchNwsBmxPeriods();
    outlookCache = { periods, source: "NWS-BMX", cachedAtMs: now };
    return NextResponse.json(
      {
        source: "NWS-BMX",
        periods,
        cachedAt: new Date(now).toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store",
          "X-ForRad-Outlook-Source": "NWS-BMX",
        },
      }
    );
  } catch (nwsError) {
    console.warn("[/api/outlook] NWS BMX failed, engaging Open-Meteo fallback:", nwsError);
  }

  try {
    const fallbackPeriods = await fetchOpenMeteoFallback();
    outlookCache = {
      periods: fallbackPeriods,
      source: "OPEN-METEO-7D",
      cachedAtMs: now,
    };
    return NextResponse.json(
      {
        source: "OPEN-METEO-7D",
        periods: fallbackPeriods,
        cachedAt: new Date(now).toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store",
          "X-ForRad-Outlook-Source": "OPEN-METEO-7D",
        },
      }
    );
  } catch (fallbackError) {
    console.error("[/api/outlook] Both NWS BMX and Open-Meteo failed:", fallbackError);

    // RFC 5861 bounded stale-if-error retention (max 60m)
    if (outlookCache && now - outlookCache.cachedAtMs < MAX_STALE_IF_ERROR_MS) {
      return NextResponse.json(
        {
          source: `${outlookCache.source}-STALE`,
          periods: outlookCache.periods,
          cachedAt: new Date(outlookCache.cachedAtMs).toISOString(),
        },
        {
          headers: {
            "Cache-Control": "no-store",
            "X-ForRad-Outlook-Source": "STALE-IF-ERROR",
          },
        }
      );
    }

    return NextResponse.json(
      { error: "Unable to hydrate 7-Day Meteorological Outlook" },
      { status: 502 }
    );
  }
}

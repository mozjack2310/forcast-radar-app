import type { ForRadAlert } from "@/lib/types";

export type OperationalTempo = "quiet" | "convective";
export type FreshnessState = "fresh" | "aging" | "rotten";

export interface TempoCadencePolicy {
  tempo: OperationalTempo;
  telemetryPollMs: number;
  agingThresholdMs: number;
  rottenThresholdMs: number;
}

export interface FreshnessEvaluation {
  state: FreshnessState;
  ageMs: number;
  ageLabel: string;
  isStaleWarning: boolean;
  isRotten: boolean;
}

const QUIET_SKY_POLICY: TempoCadencePolicy = Object.freeze({
  tempo: "quiet",
  telemetryPollMs: 60_000,      // 60s normal SWR cycle
  agingThresholdMs: 300_000,    // 5m -> aging warning
  rottenThresholdMs: 900_000,   // 15m -> RFC 5861 "rotten" ceiling
});

const CONVECTIVE_POLICY: TempoCadencePolicy = Object.freeze({
  tempo: "convective",
  telemetryPollMs: 30_000,      // 30s accelerated SWR during active warnings
  agingThresholdMs: 120_000,    // 2m -> aging warning
  rottenThresholdMs: 600_000,   // 10m -> RFC 5861 "rotten" ceiling
});

/**
 * Evaluates active NWS CAP alerts to determine whether ForRad should operate
 * in Quiet Sky tempo or accelerated Convective tempo.
 */
export function evaluateThreatTempo(
  activeAlerts: ForRadAlert[]
): TempoCadencePolicy {
  const hasSevereOrExtreme = activeAlerts.some((alert) => {
    const sev = (alert.severity_level ?? "").toLowerCase();
    const evt = (alert.event_type ?? "").toLowerCase();
    return (
      sev === "extreme" ||
      sev === "severe" ||
      evt.includes("tornado warning") ||
      evt.includes("severe thunderstorm warning") ||
      evt.includes("flash flood warning")
    );
  });

  return hasSevereOrExtreme ? CONVECTIVE_POLICY : QUIET_SKY_POLICY;
}

/**
 * Formats elapsed milliseconds into a concise NOC age string.
 */
export function formatElapsedAge(ageMs: number): string {
  const safeMs = Math.max(0, ageMs);
  const totalSec = Math.floor(safeMs / 1000);
  if (totalSec < 60) {
    return `${totalSec}s ago`;
  }
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) {
    return `${totalMin}m old`;
  }
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  return `${hours}h ${remMin}m old`;
}

/**
 * Classifies an SWR payload into RFC 5861 Fresh, Stale (Aging), or Rotten
 * based on elapsed time since last successful validation.
 */
export function evaluatePayloadFreshness(
  lastFetchedAtMs: number | null,
  nowMs: number,
  policy: TempoCadencePolicy
): FreshnessEvaluation {
  if (lastFetchedAtMs === null) {
    return {
      state: "aging",
      ageMs: 0,
      ageLabel: "awaiting sync",
      isStaleWarning: false,
      isRotten: false,
    };
  }

  const ageMs = Math.max(0, nowMs - lastFetchedAtMs);
  const ageLabel = formatElapsedAge(ageMs);

  if (ageMs >= policy.rottenThresholdMs) {
    return {
      state: "rotten",
      ageMs,
      ageLabel,
      isStaleWarning: true,
      isRotten: true,
    };
  }

  if (ageMs >= policy.agingThresholdMs) {
    return {
      state: "aging",
      ageMs,
      ageLabel,
      isStaleWarning: true,
      isRotten: false,
    };
  }

  return {
    state: "fresh",
    ageMs,
    ageLabel,
    isStaleWarning: false,
    isRotten: false,
  };
}

/**
 * Computes exact TTL (in seconds) until the next scheduled weekly publication
 * (default: U.S. Drought Monitor on Thursday at 13:30 UTC / 8:30 AM EST)
 * plus a post-release CDN propagation grace buffer (default: 900s / 15m).
 */
export function computeWeeklyAppointmentTtlSeconds(
  now: Date = new Date(),
  targetUtcDay: number = 4,     // 0=Sun ... 4=Thu
  targetUtcHour: number = 13,   // 13:30 UTC = 08:30 AM EST
  targetUtcMinute: number = 30,
  graceBufferSec: number = 900
): number {
  const candidate = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      targetUtcHour,
      targetUtcMinute,
      0,
      0
    )
  );

  const currentDay = now.getUTCDay();
  let daysUntilTarget = (targetUtcDay - currentDay + 7) % 7;
  candidate.setUTCDate(candidate.getUTCDate() + daysUntilTarget);

  const effectiveReleaseMs = candidate.getTime() + graceBufferSec * 1000;
  if (effectiveReleaseMs <= now.getTime()) {
    candidate.setUTCDate(candidate.getUTCDate() + 7);
  }

  const finalTargetMs = candidate.getTime() + graceBufferSec * 1000;
  return Math.max(60, Math.floor((finalTargetMs - now.getTime()) / 1000));
}

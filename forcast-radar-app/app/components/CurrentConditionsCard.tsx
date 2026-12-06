"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ForRadTelemetry } from "../../lib/types";
import { useWeatherStore } from "../../store/useWeatherStore";
import { formatTelemetryForDisplay } from "../../lib/telemetryMath";
import {
  evaluatePayloadFreshness,
  evaluateThreatTempo,
} from "../../lib/freshnessPolicy";

interface CurrentConditionsCardProps {
  initialData?: ForRadTelemetry | Record<string, any> | null;
  data?: ForRadTelemetry | Record<string, any> | null;
}

const isValidPayload = (
  obj: unknown
): obj is ForRadTelemetry | Record<string, any> => {
  if (!obj || typeof obj !== "object") return false;
  const target =
    "telemetry" in obj ? (obj as Record<string, any>).telemetry : obj;
  if (!target || typeof target !== "object") return false;
  return (
    target.temperature !== undefined ||
    target.temp !== undefined ||
    target.wind_speed !== undefined ||
    target.humidity !== undefined
  );
};

export default function CurrentConditionsCard({
  initialData,
  data,
}: CurrentConditionsCardProps) {
  const unit = useWeatherStore((state) => state.unit);
  const activeAlerts = useWeatherStore((state) => state.activeAlerts);

  // Determine Quiet Sky (60s) vs Convective (30s) operational cadence
  const tempoPolicy = useMemo(
    () => evaluateThreatTempo(activeAlerts),
    [activeAlerts]
  );

  // 1. Stale-While-Revalidate: Seed initial state from SSR props (instant paint)
  const [telemetry, setTelemetry] = useState<
    ForRadTelemetry | Record<string, any> | null
  >(() => {
    if (isValidPayload(initialData)) return initialData;
    if (isValidPayload(data)) return data;
    return null;
  });

  const [lastFetchedAtMs, setLastFetchedAtMs] = useState<number | null>(() =>
    isValidPayload(initialData) || isValidPayload(data) ? Date.now() : null
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const hasInitialTelemetryRef = useRef<boolean>(telemetry !== null);

  // Sync if parent SSR props change
  useEffect(() => {
    const candidate = initialData ?? data;
    if (isValidPayload(candidate)) {
      hasInitialTelemetryRef.current = true;
      setTelemetry(candidate);
      setLastFetchedAtMs(Date.now());
    }
  }, [initialData, data]);

  // 2. Visibility-Aware & Threat-Adaptive SWR Revalidation Loop
  const revalidateTelemetry = useCallback(async () => {
    try {
      const res = await fetch("/api/telemetry", {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });

      if (res.ok) {
        const freshJson = await res.json();
        if (isValidPayload(freshJson)) {
          const ts = Date.now();
          setTelemetry(freshJson);
          setLastFetchedAtMs(ts);
          setNowMs(ts);
        }
      }
    } catch {
      // RFC 5861 stale-if-error: Retain existing state up to rottenThresholdMs
    }
  }, []);

  useEffect(() => {
    if (!hasInitialTelemetryRef.current) {
      revalidateTelemetry();
    }

    const intervalId = setInterval(() => {
      // Suspend background polling while tab is hidden to save bandwidth/sockets
      if (typeof document !== "undefined" && document.hidden) {
        return;
      }
      revalidateTelemetry();
    }, tempoPolicy.telemetryPollMs);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        revalidateTelemetry();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [revalidateTelemetry, tempoPolicy.telemetryPollMs]);

  // Lightweight 15s clock tick to keep the RFC 5861 age badge accurate
  useEffect(() => {
    const ageTicker = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => clearInterval(ageTicker);
  }, []);

  const freshness = useMemo(
    () => evaluatePayloadFreshness(lastFetchedAtMs, nowMs, tempoPolicy),
    [lastFetchedAtMs, nowMs, tempoPolicy]
  );

  // Format through canonical pure math engine
  const metrics = formatTelemetryForDisplay(telemetry, unit);

  const rawObj: Record<string, any> =
    (telemetry && typeof telemetry === "object" && "telemetry" in telemetry
      ? (telemetry as Record<string, any>).telemetry
      : telemetry) || {};
  const iconUrl = rawObj.icon_url ?? rawObj.iconUrl ?? null;

  return (
    <div
      id="conditions"
      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-lg transition-colors duration-200"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-mono uppercase tracking-wider font-bold text-slate-900 dark:text-white">
              Current Conditions
            </h2>
            {tempoPolicy.tempo === "convective" && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-400 text-[9px] font-mono font-bold uppercase">
                30s Fast-SWR
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 mt-1">
            <span
              className={`h-2 w-2 rounded-full ${
                freshness.isRotten
                  ? "bg-red-500"
                  : metrics.isFallbackSource || freshness.isStaleWarning
                  ? "bg-amber-400"
                  : "bg-emerald-400 animate-pulse"
              }`}
            />
            <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400 font-semibold">
              {metrics.sourceLabel}
            </span>
            <span
              className={`text-[10px] font-mono px-1.5 py-0.2 rounded border ${
                freshness.isRotten
                  ? "bg-red-500/15 border-red-500/40 text-red-600 dark:text-red-400 font-bold"
                  : freshness.isStaleWarning
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400"
                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
              }`}
            >
              {freshness.isRotten
                ? `STALE (${freshness.ageLabel})`
                : freshness.ageLabel}
            </span>
          </div>
        </div>

        {/* Fluid Weather Icon */}
        <div className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 flex items-center justify-center p-2 shadow-sm">
          {iconUrl ? (
            <img
              src={iconUrl}
              alt={metrics.conditionText}
              className="w-full h-auto rounded-lg object-contain"
            />
          ) : (
            <span className="text-lg" role="img" aria-label="Weather condition">
              ☁️
            </span>
          )}
        </div>
      </div>

      {/* Primary Temperature Row */}
      <div className="my-4 flex items-baseline justify-between flex-wrap gap-2">
        <div className="flex items-baseline gap-1.5">
          <span className="text-4xl font-black tracking-tighter text-slate-900 dark:text-white font-mono">
            {metrics.displayTemp}
          </span>
          <span className="text-lg font-bold text-slate-500 dark:text-slate-400 font-mono">
            {metrics.tempUnitLabel}
          </span>
          <span className="ml-2 text-xs font-mono text-slate-500 dark:text-slate-400">
            {metrics.feelsLikeType}: {metrics.displayFeelsLike}
          </span>
        </div>
        <span className="text-xs font-mono font-semibold text-cyan-600 dark:text-cyan-400">
          {metrics.conditionText}
        </span>
      </div>

      {/* 2x2 Telemetry Sub-Grid */}
      <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800/80">
        {/* Wind */}
        <div className="bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800/70 rounded-lg p-3 transition-colors">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-0.5">
            Wind
          </span>
          <div className="text-sm font-bold text-slate-900 dark:text-white font-mono">
            {metrics.displayWind}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
            {metrics.displayGusts}
          </div>
        </div>

        {/* Humidity & Dewpoint */}
        <div className="bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800/70 rounded-lg p-3 transition-colors">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-0.5">
            Humidity
          </span>
          <div className="text-sm font-bold text-slate-900 dark:text-white font-mono">
            {metrics.displayHumidity}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
            Dewpoint {metrics.displayDewpoint}
          </div>
        </div>

        {/* Barometric Pressure */}
        <div className="bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800/70 rounded-lg p-3 transition-colors">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-0.5">
            Pressure
          </span>
          <div className="text-sm font-bold text-slate-900 dark:text-white font-mono">
            {metrics.displayPressure}{" "}
            <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
              {metrics.pressureUnitLabel}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
            Cloud Base {metrics.displayCloudBase}
          </div>
        </div>

        {/* Visibility */}
        <div className="bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800/70 rounded-lg p-3 transition-colors">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-0.5">
            Visibility
          </span>
          <div className="text-sm font-bold text-slate-900 dark:text-white font-mono">
            {metrics.displayVisibility}{" "}
            <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
              {metrics.visibilityUnitLabel}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
            Aviation {metrics.displayWindKnots}
          </div>
        </div>
      </div>
    </div>
  );
}

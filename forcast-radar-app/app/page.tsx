"use client";

import React, { useEffect, useState } from "react";
import { useAlertStream } from "@/hooks/useAlertStream";
import { useWeatherStore } from "@/store/useWeatherStore";
import { useRadarPlaybackStore } from "@/store/useRadarPlaybackStore";
import type { ForRadForecastPeriod } from "@/lib/types";
import MapWrapper from "@/app/components/MapWrapper";
import CurrentConditionsCard from "@/app/components/CurrentConditionsCard";
import ForecastCard from "@/app/components/ForecastCard";
import DebugAlertButton from "@/app/components/DebugAlertButton";
import AlertSidebar from "@/app/components/AlertSidebar";
import FloatingAlertDetails from "@/app/components/FloatingAlertDetails";
import AlertToast from "@/app/components/AlertToast";

/**
 * Pure extractor normalizing polymorphic /api/forecast responses
 * (Direct Array, { forecast: [] }, { periods: [] }, or NWS GeoJSON { properties: { periods: [] } })
 */
function extractForecastPeriods(payload: unknown): ForRadForecastPeriod[] {
  if (!payload || typeof payload !== "object") {
    return [];
  }
  if (Array.isArray(payload)) {
    return payload as ForRadForecastPeriod[];
  }
  const record = payload as Record<string, unknown>;
  if (Array.isArray(record.forecast)) {
    return record.forecast as ForRadForecastPeriod[];
  }
  if (Array.isArray(record.periods)) {
    return record.periods as ForRadForecastPeriod[];
  }
  if (
    record.properties &&
    typeof record.properties === "object" &&
    Array.isArray((record.properties as Record<string, unknown>).periods)
  ) {
    return (record.properties as Record<string, unknown>)
      .periods as ForRadForecastPeriod[];
  }
  return [];
}

export default function DashboardPage() {
  // 1. Mount persistent SSE stream connection at root client level
  const { isConnected, lastHeartbeat, error: streamError } = useAlertStream();

  // 2. Subscribe to global reactive weather & alert state
  const activeAlerts = useWeatherStore((state) => state.activeAlerts);
  const selectedAlert = useWeatherStore((state) => state.selectedAlert);
  const selectAlert = useWeatherStore((state) => state.selectAlert);
  const sseStatus = useWeatherStore((state) => state.sseConnectionStatus);
  const isFloatOpen = useWeatherStore((state) => state.isFloatOpen);
  const setFloatOpen = useWeatherStore((state) => state.setFloatOpen);
  const isSidebarOpen = useWeatherStore((state) => state.isSidebarOpen);
  const setSidebarOpen = useWeatherStore((state) => state.setSidebarOpen);

  // 3. Subscribe to NEXRAD Radar Layer state
  const radarOpacity = useRadarPlaybackStore((state) => state.radarOpacity);
  const setRadarOpacity = useRadarPlaybackStore(
    (state) => state.setRadarOpacity
  );

  // 4. Hydrate 7-Day Extended Outlook via same-origin BFF (/api/forecast)
  const [forecastPeriods, setForecastPeriods] = useState<
    ForRadForecastPeriod[]
  >([]);
  const [isForecastLoading, setIsForecastLoading] = useState<boolean>(true);

  useEffect(() => {
    let isMounted = true;

    const fetchForecast = async () => {
      try {
        const res = await fetch("/api/outlook", {
          method: "GET",
          headers: { Accept: "application/json" },
          cache: "no-store",
        });
        if (res.ok) {
          const json: unknown = await res.json();
          const periods = extractForecastPeriods(json);
          if (isMounted && periods.length > 0) {
            setForecastPeriods(periods);
          }
        }
      } catch {
        // Retain existing forecast state on transient network error
      } finally {
        if (isMounted) {
          setIsForecastLoading(false);
        }
      }
    };

    fetchForecast();
    const intervalId = setInterval(fetchForecast, 900000); // Revalidate every 15 mins

    return () => {
      isMounted = false;
      clearInterval(intervalId);
    };
  }, []);

  return (
    <div className="relative w-full flex flex-col gap-6 text-slate-900 dark:text-slate-50 transition-colors duration-200">
      {/* Telemetry Sub-Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-lg transition-colors duration-200">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-600 dark:text-cyan-400 font-mono font-bold text-sm">
            WX
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-wide uppercase text-slate-900 dark:text-white font-mono">
              ForRad Operations Center
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              BMX Birmingham / Central Alabama Tactical Radar
            </p>
          </div>
        </div>

        {/* SSE Stream Diagnostics */}
        <div className="flex items-center gap-4 text-xs font-mono">
          <div className="flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                isConnected
                  ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]"
                  : sseStatus === "connecting"
                  ? "bg-yellow-400 animate-pulse"
                  : "bg-red-500"
              }`}
            />
            <span className="text-slate-700 dark:text-slate-200 uppercase">
              SSE: {sseStatus}
            </span>
          </div>

          <div className="hidden sm:block text-slate-300 dark:text-slate-600">
            |
          </div>

          <div className="text-slate-600 dark:text-slate-300">
            Active Hazards:{" "}
            <span className="font-bold text-cyan-600 dark:text-cyan-400">
              {activeAlerts.length}
            </span>
          </div>

          {lastHeartbeat && (
            <>
              <div className="hidden sm:block text-slate-300 dark:text-slate-600">
                |
              </div>
              <div className="hidden md:block text-slate-600 dark:text-slate-300">
                Pulse:{" "}
                <span className="text-slate-900 dark:text-slate-100">
                  {lastHeartbeat.toLocaleTimeString()}
                </span>
              </div>
            </>
          )}
        </div>
      </header>

      {/* Stream Warning / Interruption Banner */}
      {streamError && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs font-mono text-amber-700 dark:text-amber-300">
          ⚠️ {streamError}
        </div>
      )}

      {/* TOP TWO-THIRDS VIEWPORT: Primary Operations Spatial Grid */}
      <div
        id="radar"
        className="relative grid grid-cols-1 lg:grid-cols-12 gap-6"
      >
        {/* Dynamic Leaflet Radar & GeoJSON Polygon Engine (8 of 12 Columns on Desktop) */}
        <section className="lg:col-span-8 min-h-[520px] h-[70vh] flex flex-col">
          <MapWrapper />
        </section>

        {/* Upper-Right Telemetry & Tactical Radar Deck (4 of 12 Columns on Desktop) */}
        <aside className="lg:col-span-4 flex flex-col gap-4">
          {/* Card 1: Live KBHM / Open-Meteo Current Conditions (60s SWR) */}
          <CurrentConditionsCard />

          {/* Card 2: Docked Scrollable 5-Category Active NWS Alert Feed */}
          <AlertToast />

          {/* Card 2: Spatial Target Inspection & HUD Controls */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-lg transition-colors duration-200">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-mono uppercase tracking-wider text-cyan-600 dark:text-cyan-400 font-bold">
                Spatial Target Inspection
              </h2>
              {selectedAlert && (
                <button
                  type="button"
                  onClick={() => selectAlert(null)}
                  className="text-[10px] font-mono text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 hover:border-slate-500 transition-colors cursor-pointer"
                >
                  Reset Camera
                </button>
              )}
            </div>

            {selectedAlert ? (
              <div className="flex flex-col gap-3 font-mono text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-900 dark:text-white font-bold uppercase">
                    {selectedAlert.event_type}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-red-600/20 border border-red-500/40 text-red-600 dark:text-red-400 text-[10px] font-bold uppercase">
                    {selectedAlert.severity_level}
                  </span>
                </div>

                <div className="text-slate-700 dark:text-slate-200 leading-relaxed text-[11px]">
                  {selectedAlert.headline}
                </div>

                <div className="text-slate-500 dark:text-slate-400 text-[11px] border-t border-slate-200 dark:border-slate-800 pt-2">
                  <span className="text-slate-700 dark:text-slate-300 font-semibold">
                    Areas:
                  </span>{" "}
                  {selectedAlert.active_areas?.join(", ") || "None"}
                </div>

                <div className="flex flex-col gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setFloatOpen(!isFloatOpen)}
                    className="w-full py-1.5 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-mono font-semibold transition-colors cursor-pointer"
                  >
                    {isFloatOpen ? "Hide Floating HUD" : "Show Floating HUD"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(!isSidebarOpen)}
                    className="w-full py-1.5 px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-xs font-mono font-semibold transition-colors cursor-pointer"
                  >
                    {isSidebarOpen
                      ? "Hide Bulletin Drawer"
                      : "Open Bulletin Drawer"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-slate-500 dark:text-slate-400 text-xs font-mono py-5 px-3 text-center border border-dashed border-slate-300 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950/60">
                Click a threat polygon or spawn a synthetic warning to inspect
                NWS bulletin.
              </div>
            )}
          </div>

          {/* Card 3: Tactical NEXRAD Layer & Opacity Deck */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-lg font-mono text-xs flex flex-col gap-3 transition-colors duration-200">
            <div className="flex items-center justify-between">
              <span className="uppercase tracking-wider text-slate-700 dark:text-slate-300 font-bold">
                NEXRAD N0Q Reflectivity
              </span>
              <span className="text-cyan-600 dark:text-cyan-400 font-bold">
                {Math.round(radarOpacity * 100)}%
              </span>
            </div>

            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(radarOpacity * 100)}
              onChange={(e) => setRadarOpacity(Number(e.target.value) / 100)}
              aria-label="NEXRAD Radar Layer Opacity"
              className="w-full accent-cyan-500 dark:accent-cyan-400 cursor-pointer"
            />

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRadarOpacity(0)}
                className="flex-1 py-1 px-2 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] transition-colors cursor-pointer"
              >
                Mute Radar
              </button>
              <button
                type="button"
                onClick={() => setRadarOpacity(0.75)}
                className="flex-1 py-1 px-2 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-cyan-700 dark:text-cyan-300 text-[11px] transition-colors cursor-pointer"
              >
                Default (75%)
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* BOTTOM ONE-THIRD VIEWPORT: 7-Day Extended Meteorological Outlook */}
      <section id="forecast" className="flex flex-col gap-4 pt-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-mono uppercase tracking-wider font-bold text-slate-900 dark:text-white">
            7-Day Extended Meteorological Outlook
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            NWS BMX Gridpoint Forecast
          </span>
        </div>

        {forecastPeriods.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-4 w-full">
            {forecastPeriods.slice(0, 7).map((period) => (
              <ForecastCard
                key={period.number ?? period.name}
                period={period}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/60 dark:bg-slate-900/60 p-8 text-center font-mono text-xs text-slate-500 dark:text-slate-400">
            {isForecastLoading
              ? "Hydrating 7-Day NWS Gridpoint Forecast..."
              : "⚠ Forecast telemetry awaiting next daemon cycle."}
          </div>
        )}
      </section>

      {/* DOM Elevation Layer Stacks (z-1500 Toast, z-2000 HUD, z-4000 Sidebar, z-5000 Debug) */}
      <FloatingAlertDetails />
      <AlertSidebar />
      <DebugAlertButton />
    </div>
  );
}

"use client";

import React from "react";
import { useWeatherStore } from "@/store/useWeatherStore";
import { ForRadAlert } from "@/lib/types";

const IS_DEBUG_SIMULATOR_ENABLED =
  process.env.NODE_ENV !== "production" ||
  process.env.NEXT_PUBLIC_ENABLE_ALERT_SIMULATOR === "true";

const SYNTHETIC_TORNADO_TEMPLATE: Omit<ForRadAlert, "start_time" | "end_time"> = {
  alert_id: "urn:oid:2.49.0.1.840.0.bhm.tor.20261102.001",
  event_type: "Tornado Warning",
  severity_level: "Extreme",
  urgency: "Immediate",
  headline:
    "Tornado Warning issued November 2 at 2:05 AM CST until November 2 at 2:50 AM CST by NWS Birmingham AL",
  description:
    "The National Weather Service in Birmingham has issued a\n\n" +
    "* Tornado Warning for...\n" +
    "  Central Jefferson County in central Alabama...\n" +
    "  Northwestern Shelby County in central Alabama...\n\n" +
    "* Until 250 AM CST.\n\n" +
    "* At 205 AM CST, a confirmed large and extremely dangerous tornado was located " +
    "over downtown Birmingham, moving northeast at 45 mph.\n\n" +
    "HAZARD...Damaging Tornado and Quarter Size Hail.\n" +
    "SOURCE...Radar Confirmed.\n" +
    "IMPACT...You are in a life-threatening situation. Flying debris may be deadly.",
  instruction:
    "TAKE COVER NOW! Move to a basement or an interior room on the lowest floor of a sturdy building. " +
    "Avoid windows. If you are outdoors, in a mobile home, or in a vehicle, move to the closest substantial shelter immediately.",
  active_areas: ["Jefferson, AL", "Shelby, AL", "St. Clair, AL"],
  has_polygon: true,
  polygon_coordinates: [
    [
      [-86.9204, 33.4486],
      [-86.8804, 33.5886],
      [-86.6204, 33.6486],
      [-86.5804, 33.5186],
      [-86.9204, 33.4486],
    ],
  ],
};

export function buildSyntheticTornadoAlert(): ForRadAlert {
  const nowMs = Date.now();
  return {
    ...SYNTHETIC_TORNADO_TEMPLATE,
    start_time: new Date(nowMs).toISOString(),
    end_time: new Date(nowMs + 45 * 60 * 1000).toISOString(),
  };
}

export const MOCK_SYNTHETIC_TORNADO: ForRadAlert = buildSyntheticTornadoAlert();

export default function DebugAlertButton() {
  const setActiveAlerts = useWeatherStore((state) => state.setActiveAlerts);
  const selectAlert = useWeatherStore((state) => state.selectAlert);

  if (!IS_DEBUG_SIMULATOR_ENABLED) {
    return null;
  }

  const handleSpawn = () => {
    const syntheticAlert = buildSyntheticTornadoAlert();
    setActiveAlerts([syntheticAlert]);
    selectAlert(syntheticAlert);
  };

  return (
    <button
      type="button"
      onClick={handleSpawn}
      className="fixed bottom-4 right-4 z-[5000] px-3 py-1.5 bg-red-600/90 hover:bg-red-700 text-white text-xs font-mono font-bold rounded-lg shadow-xl border border-red-500 backdrop-blur-sm transition-all hover:scale-105 active:scale-95 flex items-center gap-2 cursor-pointer"
    >
      <span>⚠️</span>
      <span>Spawn Fake Alert</span>
    </button>
  );
}

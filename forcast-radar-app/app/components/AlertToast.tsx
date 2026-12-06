"use client";

import React, { useMemo, useState } from "react";
import { useWeatherStore } from "../../store/useWeatherStore";
import { ForRadAlert } from "../../lib/types";

type AlertCategoryFilter =
  | "All"
  | "Warnings"
  | "Watches"
  | "Advisories"
  | "Statements";

const SEVERITY_RANK: Record<string, number> = {
  Extreme: 1,
  Severe: 2,
  Moderate: 3,
  Minor: 4,
  Unknown: 5,
};

function classifyAlertCategory(eventType: string): AlertCategoryFilter {
  const evt = eventType.toLowerCase();
  if (evt.includes("warning")) return "Warnings";
  if (evt.includes("watch")) return "Watches";
  if (evt.includes("advisory")) return "Advisories";
  return "Statements";
}

function formatExpirationLabel(endTime?: string | null): string {
  if (!endTime || endTime.trim() === "") {
    return "See NWS Headline";
  }
  const parsed = new Date(endTime);
  if (Number.isNaN(parsed.getTime())) {
    return "See NWS Headline";
  }
  return `Exp: ${parsed.toLocaleTimeString()}`;
}

function formatCardBanner(alert: ForRadAlert): string {
  const urgency = (alert.urgency ?? "").trim();
  if (urgency && urgency.toLowerCase() !== "unknown") {
    return `${urgency} Action Required`;
  }
  const category = classifyAlertCategory(alert.event_type);
  if (category === "Warnings") return "Active Warning — Take Action";
  if (category === "Watches") return "Active Watch — Monitor Closely";
  if (category === "Advisories") return "Weather Advisory — Use Caution";
  return "Weather Statement";
}

export default function AlertToast() {
  // Consumes Zustand store directly (no duplicate EventSource subscription!)
  const alerts = useWeatherStore((state) => state.activeAlerts);
  const selectedAlert = useWeatherStore((state) => state.selectedAlert);
  const selectAlert = useWeatherStore((state) => state.selectAlert);

  const [activeFilter, setActiveFilter] = useState<AlertCategoryFilter>("All");

  const sortedAlerts = useMemo(() => {
    return [...alerts].sort((a, b) => {
      const rankA = SEVERITY_RANK[a.severity_level] || 99;
      const rankB = SEVERITY_RANK[b.severity_level] || 99;
      return rankA - rankB;
    });
  }, [alerts]);

  const counts = useMemo(() => {
    const map: Record<AlertCategoryFilter, number> = {
      All: sortedAlerts.length,
      Warnings: 0,
      Watches: 0,
      Advisories: 0,
      Statements: 0,
    };
    for (const alert of sortedAlerts) {
      map[classifyAlertCategory(alert.event_type)] += 1;
    }
    return map;
  }, [sortedAlerts]);

  const displayAlerts = useMemo(() => {
    if (activeFilter === "All") {
      return sortedAlerts;
    }
    return sortedAlerts.filter(
      (alert) => classifyAlertCategory(alert.event_type) === activeFilter
    );
  }, [sortedAlerts, activeFilter]);

  const filterTabs: {
    key: AlertCategoryFilter;
    activeStyle: string;
  }[] = [
    { key: "All", activeStyle: "bg-blue-600 text-white" },
    { key: "Warnings", activeStyle: "bg-red-600 text-white" },
    { key: "Watches", activeStyle: "bg-amber-600 text-white" },
    { key: "Advisories", activeStyle: "bg-orange-600 text-white" },
    { key: "Statements", activeStyle: "bg-teal-600 text-white" },
  ];

  return (
    <div className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-lg flex flex-col gap-3 transition-colors duration-200">
      {/* Sticky Labeled Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-mono uppercase tracking-wider text-cyan-600 dark:text-cyan-400 font-bold">
          Active NWS Alert Feed
        </h2>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          {displayAlerts.length} / {sortedAlerts.length} Shown
        </span>
      </div>

      {/* Horizontally Scrollable 5-Category Filter Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 border-b border-slate-200 dark:border-slate-800">
        {filterTabs.map((tab) => {
          const isActive = activeFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveFilter(tab.key)}
              className={`shrink-0 whitespace-nowrap px-2.5 py-1 text-[11px] font-mono font-bold rounded-md transition-colors cursor-pointer ${
                isActive
                  ? tab.activeStyle
                  : "bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              {tab.key} ({counts[tab.key]})
            </button>
          );
        })}
      </div>

      {/* Vertically Scrollable Notification Stack (Bounded Height) */}
      {displayAlerts.length > 0 ? (
        <div className="flex flex-col gap-2.5 max-h-[270px] overflow-y-auto pr-1">
          {displayAlerts.map((alert) => {
            const category = classifyAlertCategory(alert.event_type);
            const isExtremeOrWarning =
              alert.severity_level === "Extreme" || category === "Warnings";
            const isSevereOrWatch =
              alert.severity_level === "Severe" || category === "Watches";
            const isSelected = selectedAlert?.alert_id === alert.alert_id;

            const borderAccent = isExtremeOrWarning
              ? "border-red-500"
              : isSevereOrWatch
              ? "border-amber-500"
              : "border-orange-500";
            const bannerBg = isExtremeOrWarning
              ? "bg-red-600"
              : isSevereOrWatch
              ? "bg-amber-600"
              : "bg-orange-500";

            return (
              <div
                key={alert.alert_id}
                onClick={() => selectAlert(alert)}
                className={`w-full shrink-0 rounded-lg border-l-4 border border-slate-200 dark:border-slate-800 ${borderAccent} cursor-pointer transition-all overflow-hidden bg-slate-50 dark:bg-slate-950/80 hover:border-cyan-500/60 ${
                  isSelected ? "ring-1 ring-cyan-400" : ""
                }`}
              >
                <div
                  className={`px-3 py-1 text-[10px] font-mono font-black tracking-wider uppercase text-white ${bannerBg}`}
                >
                  {formatCardBanner(alert)}
                </div>

                <div className="p-3">
                  <h3 className="text-slate-900 dark:text-white font-bold text-xs leading-tight mb-1">
                    {alert.event_type}
                  </h3>
                  <p className="text-slate-500 dark:text-slate-400 text-[11px] truncate font-mono">
                    {alert.active_areas?.join(", ") || "Alabama Sector"}
                  </p>
                  {alert.headline && (
                    <p className="mt-1 text-slate-600 dark:text-slate-300 text-[11px] line-clamp-2 leading-snug">
                      {alert.headline}
                    </p>
                  )}
                  <div className="mt-2 flex items-center gap-2 text-[10px] text-slate-500 font-mono">
                    <span>{formatExpirationLabel(alert.end_time)}</span>
                    <span className="ml-auto text-cyan-600 dark:text-cyan-400 font-semibold">
                      Inspect →
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="py-5 px-3 text-center rounded-lg border border-dashed border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 font-mono text-xs text-slate-500 dark:text-slate-400">
          {sortedAlerts.length === 0
            ? "Quiet Sky — No active NWS hazards."
            : `No active alerts in ${activeFilter} category.`}
        </div>
      )}
    </div>
  );
}

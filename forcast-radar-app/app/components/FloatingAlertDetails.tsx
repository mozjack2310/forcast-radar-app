"use client";

import React, { useState, useEffect } from "react";
import { useWeatherStore } from "../../store/useWeatherStore";

function formatAlertExpiration(endTime?: string | null): string {
  if (!endTime || endTime.trim() === "") {
    return "See NWS Headline";
  }
  const parsed = new Date(endTime);
  if (Number.isNaN(parsed.getTime())) {
    return "See NWS Headline";
  }
  return parsed.toLocaleTimeString();
}

function formatActionBanner(urgency?: string, eventType?: string): string {
  const normalizedUrgency = (urgency ?? "").trim();
  if (
    normalizedUrgency &&
    normalizedUrgency.toLowerCase() !== "unknown"
  ) {
    return `${normalizedUrgency} Action Required`;
  }
  const evt = (eventType ?? "").toLowerCase();
  if (evt.includes("warning")) return "Warning — Take Immediate Precautions";
  if (evt.includes("watch")) return "Watch — Conditions Favorable, Stay Alert";
  if (evt.includes("advisory")) return "Advisory — Use Caution";
  return "Official NWS Weather Statement";
}

export default function FloatingAlertDetails() {
  const selectedAlert = useWeatherStore((state) => state.selectedAlert);
  const isFloatOpen = useWeatherStore((state) => state.isFloatOpen);
  const setFloatOpen = useWeatherStore((state) => state.setFloatOpen);
  const setSidebarOpen = useWeatherStore((state) => state.setSidebarOpen);

  const [position, setPosition] = useState({ x: 40, y: 40 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const selectedAlertId = selectedAlert?.alert_id ?? null;

  // Reset position and open ONLY when a different alert_id is selected
  useEffect(() => {
    if (selectedAlertId) {
      setPosition({ x: 40, y: 40 });
      setFloatOpen(true);
    }
  }, [selectedAlertId, setFloatOpen]);

  if (!selectedAlert || !isFloatOpen) {
    return null;
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Never capture pointer events when clicking buttons inside the header
    if ((e.target as HTMLElement).closest("button")) {
      return;
    }
    e.stopPropagation();
    setIsDragging(true);
    setDragStart({
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      setPosition({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) {
      return;
    }
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const isSevere =
    selectedAlert.severity_level === "Severe" ||
    selectedAlert.severity_level === "Extreme";

  return (
    <div
      className="absolute z-[2000] w-80 md:w-96 bg-slate-900/95 backdrop-blur-xl border border-slate-700 shadow-2xl rounded-xl overflow-hidden flex flex-col"
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        touchAction: "none",
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {/* Draggable Header */}
      <div
        className={`cursor-grab active:cursor-grabbing p-3 flex justify-between items-center select-none border-b border-slate-800 ${
          isSevere ? "bg-red-600/85" : "bg-orange-600/85"
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <h3 className="font-black text-white text-xs md:text-sm tracking-wide uppercase truncate pr-4">
          {selectedAlert.event_type}
        </h3>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setFloatOpen(false);
          }}
          className="text-white hover:bg-white/20 rounded-full px-2 py-0.5 text-xs font-bold transition-colors cursor-pointer pointer-events-auto"
          aria-label="Close Map Card"
        >
          ✕
        </button>
      </div>

      {/* Body Content */}
      <div className="p-4 max-h-[50vh] overflow-y-auto custom-scrollbar">
        <p className="text-xs font-bold text-slate-300 mb-2 uppercase tracking-wider">
          {formatActionBanner(selectedAlert.urgency, selectedAlert.event_type)}
        </p>

        <p className="text-xs text-slate-200 leading-relaxed mb-4 line-clamp-4 whitespace-pre-wrap font-mono">
          {selectedAlert.headline || selectedAlert.description}
        </p>

        <div className="text-xs text-slate-400 space-y-1 border-t border-slate-700/50 pt-3">
          <p>
            <span className="font-semibold text-slate-300">Target Areas:</span>{" "}
            {selectedAlert.active_areas?.join(", ") || "See NWS Bulletin"}
          </p>
          <p>
            <span className="font-semibold text-slate-300">Expires:</span>{" "}
            {formatAlertExpiration(selectedAlert.end_time)}
          </p>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-700/50">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            Read Full NWS Bulletin →
          </button>
        </div>
      </div>
    </div>
  );
}

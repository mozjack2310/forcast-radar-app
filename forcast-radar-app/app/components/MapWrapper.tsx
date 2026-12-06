"use client";

import React from "react";
import dynamic from "next/dynamic";

const DynamicRadarMap = dynamic(() => import("./RadarMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full min-h-[450px] items-center justify-center rounded-xl border border-slate-800 bg-slate-950 font-mono text-xs text-slate-400">
      <div className="flex items-center gap-3">
        <div className="h-3 w-3 animate-ping rounded-full bg-cyan-500" />
        <span>INITIALIZING SPATIAL CANVAS &amp; NEXRAD RADAR...</span>
      </div>
    </div>
  ),
});

interface MapErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class MapErrorBoundary extends React.Component<
  { children: React.ReactNode },
  MapErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): MapErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || "Spatial renderer initialization error",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full min-h-[450px] flex-col items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-slate-950 p-6 text-center font-mono text-xs text-red-400">
          <div className="font-bold uppercase tracking-wider">
            Spatial Map Renderer Degraded
          </div>
          <div className="max-w-md text-slate-400">{this.state.errorMessage}</div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function MapWrapper() {
  return (
    <div className="relative z-0 h-full w-full min-h-[450px] overflow-hidden rounded-xl border border-slate-800 bg-slate-950 shadow-inner">
      <MapErrorBoundary>
        <DynamicRadarMap />
      </MapErrorBoundary>
    </div>
  );
}

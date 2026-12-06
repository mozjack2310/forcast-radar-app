"use client";

import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useWeatherStore } from "@/store/useWeatherStore";
import {
  ALERT_PANE_CONFIGS,
  resolveAlertPane,
  resolveOverlappingClick,
  sortAlertsForMapRender,
  type SpatialAlertLike,
} from "@/lib/alertSpatialStack";
import { useRadarPlaybackStore } from "@/store/useRadarPlaybackStore";
import { useMapResilience } from "@/hooks/useMapResilience";
import { ForRadAlert } from "@/lib/types";
import tokens from "@/tokens/forrad-tokens.json";

// ==============================================================================
// W3C DESIGN TOKEN PALETTE & MAP CONFIGURATION (Isolated from Component Logic)
// ==============================================================================
export const THREAT_PALETTE = Object.freeze({
  extreme: tokens.primitive.color.red["600"].$value,
  severe: tokens.primitive.color.yellow["400"].$value,
  moderate: tokens.primitive.color.teal["500"].$value,
  statement: tokens.primitive.color.orange["500"].$value,
  advisory: tokens.primitive.color.slate["400"].$value,
});

const MAP_CONFIG = Object.freeze({
  defaultCenter: [33.5186, -86.8104] as [number, number],
  defaultZoom: 8,
  darkTileUrl:
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
  tileAttribution: "&copy; Esri, HERE, Garmin, NOAA, NWS",
  nexradWmsUrl: "https://mesonet.agron.iastate.edu/cgi-bin/wms/nexrad/n0q.cgi",
  nexradLayer: "nexrad-n0q-900913",
  flyPadding: [48, 48] as [number, number],
  flyMaxZoom: 11,
  flyDurationSec: 1.2,
});

// ==============================================================================
// PURE SPATIAL, TOKEN & SECURITY HELPERS (Zero Deep Nesting)
// ==============================================================================
export function escapeHtml(unsafeText: string): string {
  return unsafeText
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\x27/g, "&#039;");
}

export function resolveThreatColor(
  eventType: string | undefined,
  severityLevel: string | undefined
): string {
  const normalizedEvent = (eventType ?? "").toLowerCase();
  const normalizedSeverity = (severityLevel ?? "").toLowerCase();

  if (
    normalizedEvent.includes("tornado") ||
    normalizedSeverity === "extreme"
  ) {
    return THREAT_PALETTE.extreme;
  }
  if (
    normalizedEvent.includes("severe thunderstorm") ||
    normalizedSeverity === "severe"
  ) {
    return THREAT_PALETTE.severe;
  }
  if (
    normalizedEvent.includes("flash flood") ||
    normalizedEvent.includes("flood warning") ||
    normalizedSeverity === "moderate"
  ) {
    return THREAT_PALETTE.moderate;
  }
  if (
    normalizedEvent.includes("special weather statement") ||
    normalizedEvent.includes("statement")
  ) {
    return THREAT_PALETTE.statement;
  }
  return THREAT_PALETTE.advisory;
}

function resolveThreatRenderWeight(alert: ForRadAlert): number {
  const color = resolveThreatColor(alert.event_type, alert.severity_level);
  if (color === THREAT_PALETTE.extreme) return 50;
  if (color === THREAT_PALETTE.severe) return 40;
  if (color === THREAT_PALETTE.moderate) return 30;
  if (color === THREAT_PALETTE.statement) return 20;
  return 10;
}

function normalizeLngLatPair(pair: unknown): [number, number] | null {
  if (!Array.isArray(pair) || pair.length < 2) {
    return null;
  }
  const first = Number(pair[0]);
  const second = Number(pair[1]);
  if (!Number.isFinite(first) || !Number.isFinite(second)) {
    return null;
  }
  // If coordinates were accidentally supplied as [lat, lng], swap to RFC 7946 [lng, lat]
  if (first > 0 && second < 0) {
    return [second, first];
  }
  return [first, second];
}

export function normalizePolygonCoordinates(
  rawCoords: unknown
): number[][][] | null {
  if (!Array.isArray(rawCoords) || rawCoords.length === 0) {
    return null;
  }

  const firstElement = rawCoords[0];
  if (!Array.isArray(firstElement) || firstElement.length === 0) {
    return null;
  }

  // Case A: 2D array representing a single exterior ring: [[lng, lat], [lng, lat], ...]
  if (typeof firstElement[0] === "number") {
    const ring = rawCoords
      .map(normalizeLngLatPair)
      .filter((pt): pt is [number, number] => pt !== null);
    return ring.length >= 3 ? [ring] : null;
  }

  // Case B: 3D array representing an array of LinearRings: [[[lng, lat], ...]]
  if (Array.isArray(firstElement[0]) && typeof firstElement[0][0] === "number") {
    const rings = rawCoords
      .map((ringCandidate: unknown) => {
        if (!Array.isArray(ringCandidate)) return [];
        return ringCandidate
          .map(normalizeLngLatPair)
          .filter((pt): pt is [number, number] => pt !== null);
      })
      .filter((ring) => ring.length >= 3);
    return rings.length > 0 ? rings : null;
  }

  // Case C: 4D MultiPolygon fallback (extract primary polygon rings)
  if (
    Array.isArray(firstElement[0]) &&
    Array.isArray(firstElement[0][0])
  ) {
    return normalizePolygonCoordinates(firstElement);
  }

  return null;
}

export function buildAlertGeoJsonFeature(
  alert: ForRadAlert
): GeoJSON.Feature<GeoJSON.Polygon> | null {
  if (!alert.has_polygon || !alert.polygon_coordinates) {
    return null;
  }

  const normalizedRings = normalizePolygonCoordinates(alert.polygon_coordinates);
  if (!normalizedRings) {
    return null;
  }

  const legacyRecord = alert as unknown as Record<string, unknown>;
  const eventName =
    alert.event_type ||
    (typeof legacyRecord.event === "string" ? legacyRecord.event : "Weather Alert");
  const severityName =
    alert.severity_level ||
    (typeof legacyRecord.severity === "string" ? legacyRecord.severity : "Unknown");

  return {
    type: "Feature",
    properties: {
      alertId: alert.alert_id,
      eventType: eventName,
      severityLevel: severityName,
      headline: alert.headline ?? "",
      activeAreas: Array.isArray(alert.active_areas)
        ? alert.active_areas.join(", ")
        : "",
    },
    geometry: {
      type: "Polygon",
      coordinates: normalizedRings,
    },
  };
}

function formatTooltipMarkup(alert: ForRadAlert): string {
  const legacyRecord = alert as unknown as Record<string, unknown>;
  const eventTitle = escapeHtml(
    alert.event_type ||
      (typeof legacyRecord.event === "string" ? legacyRecord.event : "Active Alert")
  );
  const subtitle = escapeHtml(
    alert.headline ||
      (Array.isArray(alert.active_areas) && alert.active_areas.length > 0
        ? alert.active_areas.join(", ")
        : "Click polygon to inspect NWS bulletin")
  );
  return `
    <div class="font-mono text-xs leading-snug">
      <div class="font-bold text-white uppercase tracking-wider">${eventTitle}</div>
      <div class="text-slate-300 mt-0.5 max-w-[260px] truncate">${subtitle}</div>
    </div>
  `;
}

// ==============================================================================
// SPATIAL RADAR MAP COMPONENT
// ==============================================================================
export default function RadarMap() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const nexradWmsLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const vectorLayerGroupRef = useRef<L.FeatureGroup | null>(null);
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);

  const activeAlerts = useWeatherStore((state) => state.activeAlerts);
  const selectedAlert = useWeatherStore((state) => state.selectedAlert);
  const selectAlert = useWeatherStore((state) => state.selectAlert);
  const [overlapStack, setOverlapStack] = useState<{
    hits: ForRadAlert[];
    activeIndex: number;
  } | null>(null);
  const radarOpacity = useRadarPlaybackStore((state) => state.radarOpacity);

  // Attach 100ms debounced requestAnimationFrame ResizeObserver & Theme/Drawer Resilience
  useMapResilience(mapInstance);

  // 1. Initialize Leaflet Canvas, Esri Dark Gray Basemap, and NEXRAD WMS Overlay
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) {
      return;
    }

    const map = L.map(mapContainerRef.current, {
      center: MAP_CONFIG.defaultCenter,
      zoom: MAP_CONFIG.defaultZoom,
      zoomControl: false,
    });

    L.tileLayer(MAP_CONFIG.darkTileUrl, {
      attribution: MAP_CONFIG.tileAttribution,
      maxZoom: 16,
    }).addTo(map);

    const wmsLayer = L.tileLayer
      .wms(MAP_CONFIG.nexradWmsUrl, {
        layers: MAP_CONFIG.nexradLayer,
        format: "image/png",
        transparent: true,
        opacity: useRadarPlaybackStore.getState().radarOpacity,
        attribution: "Radar &copy; IEM Nexrad",
      })
      .addTo(map);

    L.control.zoom({ position: "bottomright" }).addTo(map);

    ALERT_PANE_CONFIGS.forEach((paneCfg) => {
      const paneEl = map.createPane(paneCfg.name);
      paneEl.style.zIndex = String(paneCfg.zIndex);
    });

    const vectorGroup = L.featureGroup().addTo(map);
    nexradWmsLayerRef.current = wmsLayer;
    vectorLayerGroupRef.current = vectorGroup;
    mapInstanceRef.current = map;
    setMapInstance(map);

    return () => {
      vectorGroup.clearLayers();
      map.remove();
      nexradWmsLayerRef.current = null;
      vectorLayerGroupRef.current = null;
      mapInstanceRef.current = null;
      setMapInstance(null);
    };
  }, []);

  // 2. Dynamically Sync NEXRAD WMS Opacity without Recreating Tiles
  useEffect(() => {
    if (nexradWmsLayerRef.current) {
      nexradWmsLayerRef.current.setOpacity(radarOpacity);
    }
  }, [radarOpacity]);

  // 3. Render & Style GeoJSON Threat Polygons (5 Meteorological Panes + Ray-Casting Overlap Cycler)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const vectorGroup = vectorLayerGroupRef.current;
    if (!map || !vectorGroup) {
      return;
    }

    vectorGroup.clearLayers();

    const alertById = new Map<string, ForRadAlert>(
      activeAlerts.map((item) => [item.alert_id, item])
    );
    const spatialAlerts: SpatialAlertLike[] = activeAlerts.map((item) => ({
      alert_id: item.alert_id,
      event_type: item.event_type,
      severity_level: item.severity_level,
      has_polygon: item.has_polygon,
      polygon_coordinates: normalizePolygonCoordinates(item.polygon_coordinates),
    }));
    const sortedSpatial = sortAlertsForMapRender(spatialAlerts);

    sortedSpatial.forEach((spatialItem) => {
      const alert = alertById.get(spatialItem.alert_id);
      if (!alert) {
        return;
      }
      const feature = buildAlertGeoJsonFeature(alert);
      if (!feature) {
        return;
      }

      const paneConfig = resolveAlertPane(alert.event_type);
      const strokeColor = resolveThreatColor(
        feature.properties?.eventType,
        feature.properties?.severityLevel
      );
      const isSelected = selectedAlert?.alert_id === alert.alert_id;

      const geoJsonLayer = L.geoJSON(feature, {
        pane: paneConfig.name,
        style: {
          pane: paneConfig.name,
          color: strokeColor,
          weight: isSelected ? 4 : paneConfig.isWatch ? 2 : 2.5,
          opacity: isSelected ? 1.0 : 0.9,
          dashArray: paneConfig.isWatch ? "6 4" : undefined,
          fillColor: strokeColor,
          fillOpacity: paneConfig.isWatch
            ? isSelected
              ? 0.24
              : 0.14
            : isSelected
              ? 0.35
              : 0.2,
        },
        onEachFeature: (_feat, polygonLayer) => {
          polygonLayer.bindTooltip(formatTooltipMarkup(alert), {
            sticky: true,
            className: "forrad-map-tooltip",
          });

          polygonLayer.on("click", (event: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(event);
            const currentId =
              useWeatherStore.getState().selectedAlert?.alert_id ?? null;
            const clickResult = resolveOverlappingClick(
              event.latlng.lat,
              event.latlng.lng,
              spatialAlerts,
              currentId
            );

            if (clickResult.selected) {
              const resolvedHits = clickResult.hits
                .map((h) => alertById.get(h.alert_id))
                .filter((h): h is ForRadAlert => Boolean(h));
              const target =
                alertById.get(clickResult.selected.alert_id) ?? alert;

              setOverlapStack(
                resolvedHits.length > 1
                  ? { hits: resolvedHits, activeIndex: clickResult.activeIndex }
                  : null
              );
              selectAlert(target);
              return;
            }

            setOverlapStack(null);
            selectAlert(alert);
          });
        },
      });

      vectorGroup.addLayer(geoJsonLayer);
    });
  }, [activeAlerts, selectedAlert, selectAlert]);

  // 4. Reactive Camera Animation (map.flyToBounds) When an Alert Is Selected
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) {
      return;
    }

    if (!selectedAlert) {
      map.flyTo(MAP_CONFIG.defaultCenter, MAP_CONFIG.defaultZoom, {
        duration: 1.0,
      });
      return;
    }

    const feature = buildAlertGeoJsonFeature(selectedAlert);
    if (!feature) {
      return;
    }

    try {
      const boundsLayer = L.geoJSON(feature);
      const bounds = boundsLayer.getBounds();
      if (bounds.isValid()) {
        map.flyToBounds(bounds, {
          padding: MAP_CONFIG.flyPadding,
          maxZoom: MAP_CONFIG.flyMaxZoom,
          duration: MAP_CONFIG.flyDurationSec,
        });
      }
    } catch (err) {
      console.error(
        "[RadarMap] Failed to execute flyToBounds for selected alert:",
        err
      );
    }
  }, [selectedAlert]);

  const handleResetViewport = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setOverlapStack(null);
    selectAlert(null);
    const map = mapInstanceRef.current;
    if (map) {
      map.flyTo(MAP_CONFIG.defaultCenter, MAP_CONFIG.defaultZoom, {
        duration: 0.9,
      });
    }
  };

  const handleCycleOverlapLayer = (
    event: React.MouseEvent<HTMLButtonElement>
  ) => {
    event.stopPropagation();
    if (!overlapStack || overlapStack.hits.length < 2) {
      return;
    }
    const nextIndex = (overlapStack.activeIndex + 1) % overlapStack.hits.length;
    const nextAlert = overlapStack.hits[nextIndex];
    setOverlapStack({ hits: overlapStack.hits, activeIndex: nextIndex });
    selectAlert(nextAlert);
  };

  const activeOverlapAlert =
    overlapStack && overlapStack.hits.length > 1
      ? overlapStack.hits[overlapStack.activeIndex]
      : null;

  return (
    <div className="relative z-0 w-full h-full min-h-[450px] overflow-hidden rounded-xl border border-slate-800 bg-slate-950 shadow-inner">
      <div ref={mapContainerRef} className="w-full h-full z-0" />

      {/* Top-Right Tactical Viewport Reset Control (KBHM Central AL) */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={handleResetViewport}
        title="Reset radar view to Central Alabama (KBHM) and clear selection"
        aria-label="Reset radar view to KBHM"
        className="absolute top-3 right-3 z-[460] flex items-center gap-1.5 rounded-lg border border-slate-600/90 bg-slate-900/90 px-2.5 py-1.5 text-[11px] font-mono font-bold text-slate-100 shadow-lg backdrop-blur-sm transition-colors hover:border-cyan-400 hover:bg-slate-800 hover:text-cyan-300 cursor-pointer"
      >
        <span aria-hidden="true">⌖</span>
        <span>Reset View</span>
      </button>

      {/* Bottom-Left Overlapping Polygon Stack Switcher (Appears When Alerts Overlap) */}
      {overlapStack && activeOverlapAlert && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-3 z-[460] flex items-center gap-2 rounded-lg border border-slate-600/90 bg-slate-900/95 px-3 py-1.5 text-[11px] font-mono text-slate-100 shadow-xl backdrop-blur-sm"
        >
          <span className="font-bold text-cyan-400">
            Layer {overlapStack.activeIndex + 1}/{overlapStack.hits.length}:
          </span>
          <span className="max-w-[180px] truncate text-slate-200">
            {activeOverlapAlert.event_type}
          </span>
          <button
            type="button"
            onClick={handleCycleOverlapLayer}
            className="rounded border border-cyan-500/60 bg-cyan-950/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-200 transition-colors hover:bg-cyan-800/80 hover:text-white cursor-pointer"
          >
            Next Layer ↻
          </button>
        </div>
      )}
    </div>
  );
}

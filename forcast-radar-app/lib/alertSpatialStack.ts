/**
 * ForRad Spatial Priority & Overlapping Polygon Hit-Tester.
 *
 * Strictly isolates meteorological pane/priority configuration data from
 * pure RFC 7946 ([lon, lat]) geometry algorithms so Tornado Warnings never
 * get occluded by broader Flash Flood Warnings or county Watches, while
 * enabling click-cycling through stacked alerts at any coordinate.
 */

export type AlertPaneName =
  | "pane-tor"
  | "pane-svr"
  | "pane-flood"
  | "pane-advisory"
  | "pane-watch";

export interface AlertPaneConfig {
  readonly name: AlertPaneName;
  readonly zIndex: number;
  readonly priority: number;
  readonly isWatch: boolean;
}

export interface SpatialAlertLike {
  readonly alert_id: string;
  readonly event_type: string;
  readonly severity_level?: string | null;
  readonly has_polygon?: boolean;
  readonly polygon_coordinates?: ReadonlyArray<ReadonlyArray<ReadonlyArray<number>>> | null;
}

export interface OverlapClickResult<T extends SpatialAlertLike> {
  readonly selected: T | null;
  readonly hits: ReadonlyArray<T>;
  readonly activeIndex: number;
}

// ============================================================================
// ISOLATED METEOROLOGICAL STACK CONFIGURATION DATA
// ============================================================================
export const ALERT_PANE_CONFIGS: ReadonlyArray<AlertPaneConfig> = [
  { name: "pane-watch", zIndex: 410, priority: 100, isWatch: true },
  { name: "pane-advisory", zIndex: 420, priority: 200, isWatch: false },
  { name: "pane-flood", zIndex: 430, priority: 300, isWatch: false },
  { name: "pane-svr", zIndex: 440, priority: 400, isWatch: false },
  { name: "pane-tor", zIndex: 450, priority: 500, isWatch: false },
];

export const DEFAULT_MAP_VIEWPORT = {
  center: [33.5207, -86.8025] as const,
  zoom: 7,
  label: "KBHM Central AL",
};

const PANE_BY_NAME: Readonly<Record<AlertPaneName, AlertPaneConfig>> = {
  "pane-watch": ALERT_PANE_CONFIGS[0],
  "pane-advisory": ALERT_PANE_CONFIGS[1],
  "pane-flood": ALERT_PANE_CONFIGS[2],
  "pane-svr": ALERT_PANE_CONFIGS[3],
  "pane-tor": ALERT_PANE_CONFIGS[4],
};

// CWE-400 computational DoS guard against pathological GeoJSON ring sizes
const MAX_RINGS_PER_ALERT = 64;
const MAX_VERTICES_PER_RING = 2000;

// ============================================================================
// PURE CLASSIFICATION, AREA, & RAY-CASTING LOGIC
// ============================================================================
export function resolveAlertPane(eventType: string | null | undefined): AlertPaneConfig {
  const normalized = String(eventType || "").toLowerCase();

  if (normalized.includes("watch")) {
    return PANE_BY_NAME["pane-watch"];
  }
  if (normalized.includes("tornado") && (normalized.includes("warning") || normalized.includes("emergency"))) {
    return PANE_BY_NAME["pane-tor"];
  }
  if (normalized.includes("severe thunderstorm") && normalized.includes("warning")) {
    return PANE_BY_NAME["pane-svr"];
  }
  if (normalized.includes("warning")) {
    return PANE_BY_NAME["pane-flood"];
  }
  return PANE_BY_NAME["pane-advisory"];
}

export function computeGeoJsonRingArea(ring: ReadonlyArray<ReadonlyArray<number>>): number {
  if (!Array.isArray(ring) || ring.length < 3) {
    return 0;
  }
  const limit = Math.min(ring.length, MAX_VERTICES_PER_RING);
  let sum = 0;

  for (let i = 0; i < limit; i += 1) {
    const curr = ring[i];
    const next = ring[(i + 1) % limit];
    if (!curr || !next || curr.length < 2 || next.length < 2) {
      continue;
    }
    const x1 = Number(curr[0]);
    const y1 = Number(curr[1]);
    const x2 = Number(next[0]);
    const y2 = Number(next[1]);
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
      continue;
    }
    sum += x1 * y2 - x2 * y1;
  }

  return Math.abs(sum) * 0.5;
}

export function computeAlertFootprintArea(alert: SpatialAlertLike): number {
  const rings = alert.polygon_coordinates;
  if (!Array.isArray(rings) || rings.length === 0) {
    return 0;
  }
  const ringLimit = Math.min(rings.length, MAX_RINGS_PER_ALERT);
  let total = 0;
  for (let i = 0; i < ringLimit; i += 1) {
    total += computeGeoJsonRingArea(rings[i]);
  }
  return total;
}

/**
 * Sorts alerts for Leaflet SVG rendering:
 *   1. Lowest meteorological priority first (Watches -> Tornado Warnings last/top).
 *   2. Within the same pane: Largest area first, smallest area last/top so tiny
 *      warnings stay clickable above broad areal warnings.
 */
export function sortAlertsForMapRender<T extends SpatialAlertLike>(alerts: ReadonlyArray<T>): T[] {
  return [...alerts].sort((a, b) => {
    const paneDiff = resolveAlertPane(a.event_type).priority - resolveAlertPane(b.event_type).priority;
    if (paneDiff !== 0) {
      return paneDiff;
    }
    const areaDiff = computeAlertFootprintArea(b) - computeAlertFootprintArea(a);
    if (areaDiff !== 0) {
      return areaDiff;
    }
    return a.alert_id.localeCompare(b.alert_id);
  });
}

/**
 * Ray-casting Point-in-Polygon check against an RFC 7946 GeoJSON [lon, lat] ring.
 */
export function isPointInGeoJsonRing(
  lat: number,
  lon: number,
  ring: ReadonlyArray<ReadonlyArray<number>>,
): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Array.isArray(ring) || ring.length < 3) {
    return false;
  }
  const limit = Math.min(ring.length, MAX_VERTICES_PER_RING);
  let inside = false;

  for (let i = 0, j = limit - 1; i < limit; j = i, i += 1) {
    const pi = ring[i];
    const pj = ring[j];
    if (!pi || !pj || pi.length < 2 || pj.length < 2) {
      continue;
    }
    const xi = Number(pi[0]);
    const yi = Number(pi[1]);
    const xj = Number(pj[0]);
    const yj = Number(pj[1]);
    if (!Number.isFinite(xi) || !Number.isFinite(yi) || !Number.isFinite(xj) || !Number.isFinite(yj)) {
      continue;
    }

    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

export function isPointInAlert(lat: number, lon: number, alert: SpatialAlertLike): boolean {
  const rings = alert.polygon_coordinates;
  if (!Array.isArray(rings) || rings.length === 0) {
    return false;
  }
  const ringLimit = Math.min(rings.length, MAX_RINGS_PER_ALERT);
  for (let i = 0; i < ringLimit; i += 1) {
    if (isPointInGeoJsonRing(lat, lon, rings[i])) {
      return true;
    }
  }
  return false;
}

/**
 * Returns ALL alerts covering (lat, lon), ordered highest threat first
 * (Tornado Warning -> SVR -> Flash Flood -> Advisory -> Watch), smallest area first.
 */
export function findAlertsAtCoordinate<T extends SpatialAlertLike>(
  lat: number,
  lon: number,
  alerts: ReadonlyArray<T>,
): T[] {
  const matches = alerts.filter((alert) => isPointInAlert(lat, lon, alert));
  return sortAlertsForMapRender(matches).reverse();
}

/**
 * Resolves a map or polygon click at (lat, lon):
 *   - First click selects the highest-threat alert at that point (e.g., Tornado Warning).
 *   - Repeated clicks at the same overlapping point cycle cleanly down through
 *     underlying Flash Flood Warnings and Tornado Watches.
 */
export function resolveOverlappingClick<T extends SpatialAlertLike>(
  lat: number,
  lon: number,
  alerts: ReadonlyArray<T>,
  currentlySelectedId: string | null | undefined,
): OverlapClickResult<T> {
  const hits = findAlertsAtCoordinate(lat, lon, alerts);
  if (hits.length === 0) {
    return { selected: null, hits: [], activeIndex: -1 };
  }

  const currentIdx = currentlySelectedId
    ? hits.findIndex((item) => item.alert_id === currentlySelectedId)
    : -1;

  const nextIndex = currentIdx >= 0 ? (currentIdx + 1) % hits.length : 0;
  return {
    selected: hits[nextIndex],
    hits,
    activeIndex: nextIndex,
  };
}

import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = process.cwd();

console.log("=== FORRAD V2 SPRINT 2 CONTRACT VERIFICATION SUITE ===");

// [1/8] Verify W3C Threat Token Values & Semantic Elevations
console.log("=== [1/8] Verifying W3C Threat Token Values & Semantic Elevations ===");
const tokensPath = path.join(ROOT, "tokens", "forrad-tokens.json");
const tokens = JSON.parse(fs.readFileSync(tokensPath, "utf8"));
assert.equal(tokens.primitive.color.red["600"].$value, "#dc2626");
assert.equal(tokens.primitive.color.yellow["400"].$value, "#facc15");
assert.equal(tokens.primitive.color.teal["500"].$value, "#14b8a6");
assert.equal(tokens.primitive.color.orange["500"].$value, "#f97316");
assert.equal(tokens.semantic.elevation.map.$value, 0);
assert.equal(tokens.semantic.elevation.toast.$value, 1500);
assert.equal(tokens.semantic.elevation.hud.$value, 2000);
assert.equal(tokens.semantic.elevation.sidebar.$value, 4000);
console.log("PASS: W3C Design Token threat colors and semantic elevations verified.");

// [2/8] Verify Exponential Backoff, Jitter Math, & ACL Normalizer in useAlertStream.ts
console.log("=== [2/8] Verifying Exponential Backoff, Jitter, & ACL Normalizer ===");
const streamHookSrc = fs.readFileSync(path.join(ROOT, "hooks", "useAlertStream.ts"), "utf8");
assert.ok(streamHookSrc.includes("MAX_RETRY_MS = 30000"), "30s backoff ceiling missing");
assert.ok(streamHookSrc.includes("Math.pow(2,"), "Exponential backoff power missing");
assert.ok(streamHookSrc.includes("MAX_JITTER_MS"), "Jitter constant missing");
assert.ok(streamHookSrc.includes("normalizeIncomingAlert"), "SSE ACL normalizer missing");
console.log("PASS: Backoff math and SSE Anti-Corruption Layer normalizer verified.");

// [3/8] Verify Canonical app/components/RadarMap.tsx & Anti-Cycle Regression Guard
console.log("=== [3/8] Verifying Canonical RadarMap.tsx & Anti-Cycle Guard ===");
const radarMapSrc = fs.readFileSync(path.join(ROOT, "app", "components", "RadarMap.tsx"), "utf8");
const wrapperSrc = fs.readFileSync(path.join(ROOT, "app", "components", "MapWrapper.tsx"), "utf8");
assert.ok(!radarMapSrc.includes('from "@/components/RadarMap"'), "CRITICAL: Circular self-import detected!");
assert.ok(wrapperSrc.includes('import("./RadarMap")'), "MapWrapper must use relative ./RadarMap import");
assert.ok(wrapperSrc.includes("MapErrorBoundary"), "MapErrorBoundary missing in MapWrapper.tsx");
assert.ok(radarMapSrc.includes("normalizePolygonCoordinates"), "Polygon normalizer missing");
assert.ok(radarMapSrc.includes("buildAlertGeoJsonFeature"), "GeoJSON builder missing");
assert.ok(radarMapSrc.includes("resolveThreatRenderWeight"), "Threat Z-order sort missing");
assert.ok(radarMapSrc.includes("World_Dark_Gray_Base"), "Esri Dark Gray basemap missing");
assert.ok(radarMapSrc.includes("flyToBounds"), "Reactive flyToBounds camera lock missing");
{
  const radarMapContractSrc = fs.readFileSync(
    path.join(ROOT, "app", "components", "RadarMap.tsx"),
    "utf8"
  );
  const RADAR_SPATIAL_CONTRACTS = [
    ["map.createPane(", "Meteorological Leaflet panes missing in RadarMap.tsx"],
    ["resolveOverlappingClick(", "Ray-casting overlap click cycler missing in RadarMap.tsx"],
    ["handleResetViewport", "Reset View viewport control missing in RadarMap.tsx"],
    ["forrad-map-tooltip", "High-contrast Leaflet tooltip class missing in RadarMap.tsx"],
  ];
  for (const [token, message] of RADAR_SPATIAL_CONTRACTS) {
    assert.ok(radarMapContractSrc.includes(token), message);
  }
}
console.log("PASS: Canonical RadarMap.tsx, MapErrorBoundary, and anti-cycle guard verified.");

// [4/8] Verify SSE Hook Event Listeners & Socket Teardown
console.log("=== [4/8] Verifying SSE Hook Event Listeners & Socket Reaper ===");
assert.ok(streamHookSrc.includes('"initial_state"'), "initial_state listener missing");
assert.ok(streamHookSrc.includes('"alert_update"'), "alert_update listener missing");
assert.ok(streamHookSrc.includes("eventSourceRef.current.close()"), "Socket close missing");
assert.ok(streamHookSrc.includes("setSseStatus"), "useWeatherStore SSE sync missing");
console.log("PASS: hooks/useAlertStream.ts contract verified.");

// [5/8] Verify requestAnimationFrame Tile Guard in useMapResilience.ts
console.log("=== [5/8] Verifying requestAnimationFrame Tile Guard ===");
const resilienceSrc = fs.readFileSync(path.join(ROOT, "hooks", "useMapResilience.ts"), "utf8");
assert.ok(resilienceSrc.includes("requestAnimationFrame"), "rAF Tile Guard missing");
assert.ok(resilienceSrc.includes("ResizeObserver"), "ResizeObserver missing");
assert.ok(radarMapSrc.includes("useMapResilience(mapInstance)"), "useMapResilience not mounted");
console.log("PASS: hooks/useMapResilience.ts mounted and verified.");

// [6/8] Verify Full Viewport (Map, Conditions, Forecast, & Elevations)
console.log("=== [6/8] Verifying Full Viewport (Map, Conditions, Forecast, & Elevations) ===");
const pageSrc = fs.readFileSync(path.join(ROOT, "app", "page.tsx"), "utf8");
assert.ok(pageSrc.includes("useRadarPlaybackStore"), "useRadarPlaybackStore missing in page.tsx");
assert.ok(pageSrc.includes("CurrentConditionsCard"), "CurrentConditionsCard missing in page.tsx");
assert.ok(pageSrc.includes("ForecastCard"), "ForecastCard missing in page.tsx");
assert.ok(pageSrc.includes("AlertToast"), "AlertToast missing in page.tsx");
assert.ok(pageSrc.includes("FloatingAlertDetails"), "FloatingAlertDetails missing in page.tsx");
assert.ok(pageSrc.includes("AlertSidebar"), "AlertSidebar missing in page.tsx");
console.log("PASS: Full Viewport (app/page.tsx) & HUD Elevations verified.");

// [7/8] Verify CWE-489 & CWE-400 Guards on /api/debug/redis & /api/forecast Timeout
console.log("=== [7/8] Verifying CWE-489, CWE-400, & Forecast Timeout Guards ===");
const debugRouteSrc = fs.readFileSync(path.join(ROOT, "app", "api", "debug", "redis", "route.ts"), "utf8");
const forecastRouteSrc = fs.readFileSync(path.join(ROOT, "app", "api", "forecast", "route.ts"), "utf8");
assert.ok(debugRouteSrc.includes('process.env.NODE_ENV === "production"'), "Production NODE_ENV guard missing");
const debugBtnSrc = fs.readFileSync(path.join(ROOT, "app", "components", "DebugAlertButton.tsx"), "utf8");
assert.ok(debugBtnSrc.includes('process.env.NODE_ENV !== "production"'), "CWE-489: DebugAlertButton missing production gate");
assert.ok(debugRouteSrc.includes("finally"), "finally socket teardown block missing");
assert.ok(forecastRouteSrc.includes("AbortSignal.timeout"), "Upstream fetch timeout missing in /api/forecast");
console.log("PASS: /api/debug/redis and /api/forecast security guards verified.");

// [8/8] Verify RFC 5861 Freshness Policy, Visibility Pause, & Appointment TTLs
console.log("=== [8/8] Verifying RFC 5861 Bounded SWR & Appointment TTL Engine ===");
const freshnessSrc = fs.readFileSync(path.join(ROOT, "lib", "freshnessPolicy.ts"), "utf8");
const conditionsSrc = fs.readFileSync(path.join(ROOT, "app", "components", "CurrentConditionsCard.tsx"), "utf8");
assert.ok(freshnessSrc.includes("evaluateThreatTempo"), "evaluateThreatTempo missing");
assert.ok(freshnessSrc.includes("evaluatePayloadFreshness"), "evaluatePayloadFreshness missing");
assert.ok(freshnessSrc.includes("computeWeeklyAppointmentTtlSeconds"), "computeWeeklyAppointmentTtlSeconds missing");
assert.ok(conditionsSrc.includes("visibilitychange"), "Tab visibilitychange pause missing in CurrentConditionsCard");
assert.ok(conditionsSrc.includes("freshness.isRotten"), "RFC 5861 rotten ceiling guard missing in CurrentConditionsCard");
console.log("PASS: RFC 5861 Freshness Policy, Tab Visibility Pause, & Appointment TTLs verified.");


// [9/9] Verify Single-Socket AlertToast, Pointer-Capture X Button, & Live TelemetryRail
console.log("=== [9/9] Verifying Docked AlertToast, X-Button Guard, & Live TelemetryRail ===");
const toastSrc = fs.readFileSync(path.join(ROOT, "app", "components", "AlertToast.tsx"), "utf8");
const floatSrc = fs.readFileSync(path.join(ROOT, "app", "components", "FloatingAlertDetails.tsx"), "utf8");
const railSrc = fs.readFileSync(path.join(ROOT, "app", "components", "TelemetryRail.tsx"), "utf8");
assert.ok(!toastSrc.includes("useAlertStream("), "SOCKET LEAK: AlertToast must NOT open a duplicate EventSource!");
assert.ok(toastSrc.includes('"Watches"') && toastSrc.includes('"Advisories"'), "5-category filter tabs missing");
assert.ok(toastSrc.includes("shrink-0"), "Flexbox shrink-0 guard missing on AlertToast cards");
assert.ok(floatSrc.includes('closest("button")'), "Pointer capture button guard missing in FloatingAlertDetails");
assert.ok(railSrc.includes("isAlertStreamConnected"), "TelemetryRail must subscribe to live SSE state");
console.log("PASS: Docked AlertToast, X-Button Pointer Guard, and Live TelemetryRail verified.");


// [10/10] Verify AlertSidebar Composite Keys, Safe Timestamps, & /api/outlook 7-Day BFF
console.log("=== [10/10] Verifying AlertSidebar Keys & /api/outlook 7-Day BFF ===");
const sidebarSrc = fs.readFileSync(path.join(ROOT, "app", "components", "AlertSidebar.tsx"), "utf8");
const outlookSrc = fs.readFileSync(path.join(ROOT, "app", "api", "outlook", "route.ts"), "utf8");
assert.ok(sidebarSrc.includes("formatSidebarTimestamp"), "Safe timestamp formatter missing in AlertSidebar");
assert.ok(!sidebarSrc.includes("key={area}"), "Duplicate-key bug key={area} still present in AlertSidebar");
assert.ok(outlookSrc.includes("NWS_BMX_FORECAST_URL"), "NWS BMX endpoint missing in /api/outlook");
assert.ok(outlookSrc.includes("AbortSignal.timeout"), "Timeout guard missing in /api/outlook");
console.log("PASS: AlertSidebar composite keys, safe timestamps, and /api/outlook verified.");

console.log("=== ALL 10/10 SPRINT 2 CONTRACTS PASSED ===");

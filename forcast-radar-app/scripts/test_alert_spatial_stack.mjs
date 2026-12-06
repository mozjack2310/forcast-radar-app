import assert from "node:assert/strict";
import {
  ALERT_PANE_CONFIGS,
  computeAlertFootprintArea,
  findAlertsAtCoordinate,
  resolveAlertPane,
  resolveOverlappingClick,
  sortAlertsForMapRender,
} from "../lib/alertSpatialStack.ts";

// Realistic nested/overlapping Alabama polygons in RFC 7946 [lon, lat] format
const MOCK_TORNADO_WATCH = {
  alert_id: "urn:oid:tor-watch-717",
  event_type: "Tornado Watch",
  severity_level: "Extreme",
  has_polygon: true,
  polygon_coordinates: [[
    [-88.2, 33.4],
    [-86.4, 33.4],
    [-86.4, 34.9],
    [-88.2, 34.9],
    [-88.2, 33.4],
  ]],
};

const MOCK_FLASH_FLOOD_WARNING = {
  alert_id: "urn:oid:ffw-lamar-marion-winston",
  event_type: "Flash Flood Warning",
  severity_level: "Severe",
  has_polygon: true,
  polygon_coordinates: [[
    [-88.1, 33.7],
    [-87.2, 33.7],
    [-87.2, 34.35],
    [-88.1, 34.35],
    [-88.1, 33.7],
  ]],
};

const MOCK_SMALL_FLASH_FLOOD_WARNING = {
  alert_id: "urn:oid:ffw-localized",
  event_type: "Flash Flood Warning",
  severity_level: "Severe",
  has_polygon: true,
  polygon_coordinates: [[
    [-87.85, 33.95],
    [-87.65, 33.95],
    [-87.65, 34.10],
    [-87.85, 34.10],
    [-87.85, 33.95],
  ]],
};

const MOCK_TORNADO_WARNING = {
  alert_id: "urn:oid:tor-warn-marion",
  event_type: "Tornado Warning",
  severity_level: "Extreme",
  has_polygon: true,
  polygon_coordinates: [[
    [-87.9, 33.9],
    [-87.6, 33.9],
    [-87.6, 34.15],
    [-87.9, 34.15],
    [-87.9, 33.9],
  ]],
};

const MOCK_NULL_GEOM_ADVISORY = {
  alert_id: "urn:oid:adv-null-geom",
  event_type: "Wind Advisory",
  severity_level: "Moderate",
  has_polygon: false,
  polygon_coordinates: null,
};

const ALL_ALERTS = [
  MOCK_TORNADO_WARNING,
  MOCK_FLASH_FLOOD_WARNING,
  MOCK_TORNADO_WATCH,
  MOCK_SMALL_FLASH_FLOOD_WARNING,
  MOCK_NULL_GEOM_ADVISORY,
];

// 1. Verify strictly ascending meteorological pane z-index order
assert.equal(ALERT_PANE_CONFIGS.length, 5);
assert.equal(resolveAlertPane("Tornado Watch").name, "pane-watch");
assert.equal(resolveAlertPane("Wind Advisory").name, "pane-advisory");
assert.equal(resolveAlertPane("Flash Flood Warning").name, "pane-flood");
assert.equal(resolveAlertPane("Severe Thunderstorm Warning").name, "pane-svr");
assert.equal(resolveAlertPane("Tornado Warning").name, "pane-tor");
assert.ok(
  resolveAlertPane("Tornado Warning").zIndex > resolveAlertPane("Flash Flood Warning").zIndex &&
    resolveAlertPane("Flash Flood Warning").zIndex > resolveAlertPane("Tornado Watch").zIndex,
  "Tornado Warning must always stack above Flash Flood Warning and Tornado Watch",
);

// 2. Verify render sort puts Watches first (bottom), Tornado Warnings last (top),
//    and smaller localized Flash Flood Warning above larger areal Flash Flood Warning
const renderOrder = sortAlertsForMapRender(ALL_ALERTS).map((a) => a.alert_id);
assert.deepEqual(renderOrder, [
  "urn:oid:tor-watch-717",
  "urn:oid:adv-null-geom",
  "urn:oid:ffw-lamar-marion-winston",
  "urn:oid:ffw-localized",
  "urn:oid:tor-warn-marion",
]);
assert.ok(
  computeAlertFootprintArea(MOCK_TORNADO_WATCH) > computeAlertFootprintArea(MOCK_FLASH_FLOOD_WARNING),
  "Watch footprint area must exceed Flash Flood footprint area",
);

// 3. Verify Point-in-Polygon overlap detection at (34.02, -87.75) inside all 4 polygons
const hitsAtCore = findAlertsAtCoordinate(34.02, -87.75, ALL_ALERTS).map((a) => a.alert_id);
assert.deepEqual(hitsAtCore, [
  "urn:oid:tor-warn-marion",
  "urn:oid:ffw-localized",
  "urn:oid:ffw-lamar-marion-winston",
  "urn:oid:tor-watch-717",
]);

// 4. Verify click cycling: Click 1 = Tornado Warning -> Click 2 = Localized FFW -> Click 3 = Broad FFW -> Click 4 = Tornado Watch -> Click 5 wraps to Tornado Warning
const c1 = resolveOverlappingClick(34.02, -87.75, ALL_ALERTS, null);
assert.equal(c1.selected?.alert_id, "urn:oid:tor-warn-marion");
assert.equal(c1.activeIndex, 0);

const c2 = resolveOverlappingClick(34.02, -87.75, ALL_ALERTS, c1.selected?.alert_id);
assert.equal(c2.selected?.alert_id, "urn:oid:ffw-localized");
assert.equal(c2.activeIndex, 1);

const c3 = resolveOverlappingClick(34.02, -87.75, ALL_ALERTS, c2.selected?.alert_id);
assert.equal(c3.selected?.alert_id, "urn:oid:ffw-lamar-marion-winston");

const c4 = resolveOverlappingClick(34.02, -87.75, ALL_ALERTS, c3.selected?.alert_id);
assert.equal(c4.selected?.alert_id, "urn:oid:tor-watch-717");

const c5 = resolveOverlappingClick(34.02, -87.75, ALL_ALERTS, c4.selected?.alert_id);
assert.equal(c5.selected?.alert_id, "urn:oid:tor-warn-marion");

// 5. Verify outside click & NaN edge-case resilience
const miss = resolveOverlappingClick(32.3, -86.3, ALL_ALERTS, null);
assert.equal(miss.selected, null);
assert.equal(miss.hits.length, 0);

const nanHit = resolveOverlappingClick(Number.NaN, -87.75, ALL_ALERTS, null);
assert.equal(nanHit.selected, null);

console.log("PASS: All 5 alertSpatialStack geospatial priority, PIP, and overlap-cycling assertions verified.");

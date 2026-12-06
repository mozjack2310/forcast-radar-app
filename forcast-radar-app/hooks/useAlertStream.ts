"use client";

import { useEffect, useRef, useState } from "react";
import { useWeatherStore, SSEConnectionStatus } from "@/store/useWeatherStore";
import type { ForRadAlert } from "@/lib/types";

const BASE_RETRY_MS = 1000;
const MAX_RETRY_MS = 30000;
const MAX_JITTER_MS = 500;

export interface UseAlertStreamReturn {
  isConnected: boolean;
  isSocketConnected: boolean;
  lastHeartbeat: Date | null;
  error: string | null;
  sseConnectionStatus: SSEConnectionStatus;
}

function isAlertRecord(item: unknown): item is Record<string, unknown> {
  return (
    typeof item === "object" &&
    item !== null &&
    ("alert_id" in item || "id" in item) &&
    ("event_type" in item || "event" in item)
  );
}

/**
 * Anti-Corruption Layer normalizer reconciling backend Pydantic v2 fields
 * into canonical frontend ForRadAlert objects without fabricating timestamps.
 */
export function normalizeIncomingAlert(raw: Record<string, unknown>): ForRadAlert {
  const alertId = String(raw.alert_id ?? raw.id ?? "UNKNOWN_ALERT_ID");
  const eventType = String(raw.event_type ?? raw.event ?? "Weather Alert");
  const severityLevel = String(raw.severity_level ?? raw.severity ?? "Unknown");
  const urgency =
    typeof raw.urgency === "string" && raw.urgency.trim().length > 0
      ? raw.urgency.trim()
      : "Unknown";
  const headline = typeof raw.headline === "string" ? raw.headline : null;
  const description =
    typeof raw.description === "string" && raw.description.trim().length > 0
      ? raw.description
      : "No official description provided by National Weather Service.";
  const instruction =
    typeof raw.instruction === "string" ? raw.instruction : null;

  const rawAreaList = Array.isArray(raw.active_areas)
    ? raw.active_areas.map((a) => String(a).trim()).filter(Boolean)
    : typeof raw.area_desc === "string"
    ? raw.area_desc
        .split(";")
        .map((area) => area.trim())
        .filter(Boolean)
    : [];

  // Deduplicate repeated county names across multi-state NWS bulletins
  const activeAreas = Array.from(new Set(rawAreaList));

  const rawCoords = raw.polygon_coordinates ?? raw.coordinates ?? null;
  const hasPolygon = Boolean(raw.has_polygon && rawCoords);

  // Preserve absence as empty string rather than fabricating wall-clock dates
  const startTime =
    typeof raw.start_time === "string" ? raw.start_time : "";
  const endTime =
    typeof raw.end_time === "string" ? raw.end_time : "";

  return {
    alert_id: alertId,
    event_type: eventType,
    severity_level: severityLevel,
    urgency,
    headline,
    description,
    instruction,
    active_areas: activeAreas,
    start_time: startTime,
    end_time: endTime,
    has_polygon: hasPolygon,
    polygon_coordinates: Array.isArray(rawCoords) ? rawCoords : null,
  };
}

export function useAlertStream(
  streamUrl: string = "/api/v1/alerts/stream"
): UseAlertStreamReturn {
  const [lastHeartbeat, setLastHeartbeatState] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  const setAlerts = useWeatherStore((state) => state.setAlerts);
  const setSseStatus = useWeatherStore((state) => state.setSseStatus);
  const setStoreHeartbeat = useWeatherStore((state) => state.setLastHeartbeat);
  const isAlertStreamConnected = useWeatherStore(
    (state) => state.isAlertStreamConnected
  );
  const sseConnectionStatus = useWeatherStore(
    (state) => state.sseConnectionStatus
  );

  const retryAttemptRef = useRef<number>(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    let isUnmounted = false;

    const closeActiveSocket = () => {
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (eventSourceRef.current !== null) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };

    const recordHeartbeat = () => {
      const now = new Date();
      setLastHeartbeatState(now);
      setStoreHeartbeat(now.toISOString());
    };

    const handleIncomingFrame = (rawEventData: string, eventLabel: string) => {
      try {
        const parsed: unknown = JSON.parse(rawEventData);
        if (Array.isArray(parsed) && parsed.every(isAlertRecord)) {
          const normalized = parsed.map(normalizeIncomingAlert);
          setAlerts(normalized);
          recordHeartbeat();
        } else {
          console.error(
            `[ForRad SSE] Rejected malformed ${eventLabel} payload.`
          );
        }
      } catch (err) {
        console.error(
          `[ForRad SSE] Failed to parse ${eventLabel} JSON frame:`,
          err
        );
      }
    };

    const connectStream = () => {
      if (isUnmounted) {
        return;
      }

      closeActiveSocket();
      setSseStatus("connecting");

      try {
        const es = new EventSource(streamUrl);
        eventSourceRef.current = es;

        es.onopen = () => {
          if (isUnmounted) {
            es.close();
            return;
          }
          retryAttemptRef.current = 0;
          setError(null);
          setSseStatus("connected");
          recordHeartbeat();
        };

        es.addEventListener("initial_state", (event: MessageEvent) => {
          if (!isUnmounted) {
            handleIncomingFrame(event.data, "initial_state");
          }
        });

        es.addEventListener("alert_update", (event: MessageEvent) => {
          if (!isUnmounted) {
            handleIncomingFrame(event.data, "alert_update");
          }
        });

        es.onerror = () => {
          es.close();
          eventSourceRef.current = null;

          if (isUnmounted) {
            return;
          }

          setSseStatus("error");

          const expBackoff = Math.min(
            MAX_RETRY_MS,
            BASE_RETRY_MS * Math.pow(2, retryAttemptRef.current)
          );
          const jitter = Math.floor(Math.random() * MAX_JITTER_MS);
          const nextDelayMs = expBackoff + jitter;

          retryAttemptRef.current += 1;
          setError(
            `SSE stream interrupted. Reconnecting in ${(
              nextDelayMs / 1000
            ).toFixed(1)}s...`
          );

          retryTimerRef.current = setTimeout(connectStream, nextDelayMs);
        };
      } catch (err) {
        setSseStatus("error");
        setError(`Failed to initialize EventSource: ${String(err)}`);
      }
    };

    connectStream();

    return () => {
      isUnmounted = true;
      closeActiveSocket();
      setSseStatus("disconnected");
    };
  }, [streamUrl, setAlerts, setSseStatus, setStoreHeartbeat]);

  return {
    isConnected: isAlertStreamConnected,
    isSocketConnected: isAlertStreamConnected,
    lastHeartbeat,
    error,
    sseConnectionStatus,
  };
}

import { create } from "zustand";
import { ForRadAlert } from "@/lib/types";

export type { ForRadAlert, ForRadAlert as WeatherAlert } from "@/lib/types";

export type SSEConnectionStatus =
  | "connecting"
  | "connected"
  | "disconnected"
  | "error";

// ==============================================================================
// PURE STATE RECONCILIATION LOGIC (Isolated from Store Creation)
// ==============================================================================
export function reconcileSelectedAlert(
  currentSelected: ForRadAlert | null,
  incomingAlerts: ForRadAlert[]
): ForRadAlert | null {
  if (incomingAlerts.length === 0) {
    return null;
  }
  if (!currentSelected) {
    return null;
  }
  const updatedMatch = incomingAlerts.find(
    (alert) => alert.alert_id === currentSelected.alert_id
  );
  return updatedMatch ?? currentSelected;
}

// ==============================================================================
// ZUSTAND STORE CONTRACT & IMPLEMENTATION
// ==============================================================================
export interface WeatherState {
  unit: "imperial" | "metric";
  toggleUnit: () => void;

  activeAlerts: ForRadAlert[];
  setActiveAlerts: (alerts: ForRadAlert[]) => void;
  setAlerts: (alerts: ForRadAlert[]) => void;

  selectedAlert: ForRadAlert | null;
  setSelectedAlert: (alert: ForRadAlert | null) => void;
  selectAlert: (alert: ForRadAlert | null) => void;

  sseConnectionStatus: SSEConnectionStatus;
  setSseStatus: (status: SSEConnectionStatus) => void;

  isAlertStreamConnected: boolean;
  setAlertStreamConnected: (connected: boolean) => void;

  lastHeartbeat: string | null;
  setLastHeartbeat: (isoTimestamp: string | null) => void;

  isSidebarOpen: boolean;
  setSidebarOpen: (isOpen: boolean) => void;

  isFloatOpen: boolean;
  setFloatOpen: (isOpen: boolean) => void;

  isDebuggerOpen: boolean;
  toggleDebugger: () => void;
}

export const useWeatherStore = create<WeatherState>((set) => ({
  unit: "imperial",
  toggleUnit: () =>
    set((state) => ({
      unit: state.unit === "imperial" ? "metric" : "imperial",
    })),

  activeAlerts: [],
  setActiveAlerts: (alerts) =>
    set((state) => ({
      activeAlerts: alerts,
      selectedAlert: reconcileSelectedAlert(state.selectedAlert, alerts),
    })),
  setAlerts: (alerts) =>
    set((state) => ({
      activeAlerts: alerts,
      selectedAlert: reconcileSelectedAlert(state.selectedAlert, alerts),
    })),

  selectedAlert: null,
  setSelectedAlert: (alert) => set({ selectedAlert: alert }),
  selectAlert: (alert) =>
    set({
      selectedAlert: alert,
      isSidebarOpen: alert !== null,
      isFloatOpen: alert !== null,
    }),

  sseConnectionStatus: "disconnected",
  setSseStatus: (status) =>
    set({
      sseConnectionStatus: status,
      isAlertStreamConnected: status === "connected",
    }),

  isAlertStreamConnected: false,
  setAlertStreamConnected: (connected) =>
    set({
      isAlertStreamConnected: connected,
      sseConnectionStatus: connected ? "connected" : "disconnected",
    }),

  lastHeartbeat: null,
  setLastHeartbeat: (isoTimestamp) => set({ lastHeartbeat: isoTimestamp }),

  isSidebarOpen: false,
  setSidebarOpen: (isOpen) => set({ isSidebarOpen: isOpen }),

  isFloatOpen: false,
  setFloatOpen: (isOpen) => set({ isFloatOpen: isOpen }),

  isDebuggerOpen: false,
  toggleDebugger: () =>
    set((state) => ({ isDebuggerOpen: !state.isDebuggerOpen })),
}));

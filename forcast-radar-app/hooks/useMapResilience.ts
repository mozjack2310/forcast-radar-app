"use client";

import { useEffect } from "react";
import type { Map as LeafletMap } from "leaflet";

const RESIZE_DEBOUNCE_MS = 100;

/**
 * Observes both container layout shifts (ResizeObserver) and root theme switches
 * (MutationObserver on document.documentElement class attribute) to ensure
 * Leaflet recalculates its viewport tile grid without gray or missing tiles.
 */
export function useMapResilience(mapInstance: LeafletMap | null) {
  useEffect(() => {
    if (!mapInstance) {
      return;
    }

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;

    const triggerInvalidateSize = () => {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(() => {
        rafId = window.requestAnimationFrame(() => {
          mapInstance.invalidateSize({ animate: false });
        });
      }, RESIZE_DEBOUNCE_MS);
    };

    const containerElement = mapInstance.getContainer();
    const resizeObserver = new ResizeObserver(() => {
      triggerInvalidateSize();
    });
    resizeObserver.observe(containerElement);

    const mutationObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (
          mutation.type === "attributes" &&
          (mutation.attributeName === "class" ||
            mutation.attributeName === "data-theme")
        ) {
          triggerInvalidateSize();
          break;
        }
      }
    });

    mutationObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [mapInstance]);
}

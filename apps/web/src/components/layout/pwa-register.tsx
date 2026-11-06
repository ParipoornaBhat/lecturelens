"use client";

import { useEffect } from "react";

/**
 * Registers the offline shell service worker when supported.
 */
export function PwaRegister() {
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      process.env.NODE_ENV === "production"
    ) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          // Service worker registered
        })
        .catch(() => {
          // Registration ignored
        });
    }
  }, []);

  return null;
}

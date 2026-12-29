"use client";

import { useSyncExternalStore } from "react";

import { pluginsEnabledFromAvailability } from "@/lib/plugins-enabled";

let enabled = false;
let started = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function load(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  void fetch("/api/plugins/availability")
    .then((res) => (res.ok ? res.json() : null))
    .then((body) => {
      enabled = pluginsEnabledFromAvailability(body);
      emit();
    })
    .catch(() => {
      enabled = false;
      emit();
    });
}

/** Follows GET /plugins/availability. Hidden until that answer is true. */
export function usePluginsEnabled(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      load();
      return () => listeners.delete(listener);
    },
    () => enabled,
    () => false,
  );
}

"use client";

import { useMemo, useSyncExternalStore } from "react";
import { getStoredSnapshot, subscribeLocalStorage } from "./storage";

export function useStoredValue<T>(key: string, fallback: T): T {
  const serialized = useSyncExternalStore(
    subscribeLocalStorage,
    () => getStoredSnapshot(key, fallback),
    () => JSON.stringify(fallback),
  );
  return useMemo(() => {
    try {
      return JSON.parse(serialized) as T;
    } catch (error) {
      console.error(`Could not parse local Sevarth data (${key}).`, error);
      return fallback;
    }
  }, [fallback, key, serialized]);
}

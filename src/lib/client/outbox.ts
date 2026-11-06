"use client";

import { createStore, del, entries, set, type UseStore } from "idb-keyval";

/**
 * Durable client-side outbox backed by IndexedDB. Anything the server hasn't acknowledged
 * (audio chunks, board ops, bookmarks) survives refreshes, crashes and Wi-Fi drops.
 * Falls back to memory when IndexedDB is unavailable (private mode in some browsers).
 */
export class Outbox<T> {
  private store: UseStore | null = null;
  private memory = new Map<string, T>();

  constructor(private name: string) {
    if (typeof indexedDB !== "undefined") {
      try {
        this.store = createStore(`lecturelens-${name}`, "items");
      } catch {
        this.store = null;
      }
    }
  }

  get durable() {
    return this.store !== null;
  }

  async put(key: string, value: T) {
    this.memory.set(key, value);
    if (this.store) await set(key, value, this.store).catch(() => {});
  }

  async remove(key: string) {
    this.memory.delete(key);
    if (this.store) await del(key, this.store).catch(() => {});
  }

  /** All pending items whose key starts with `prefix`, sorted by key. */
  async list(prefix = ""): Promise<[string, T][]> {
    let all: [string, T][] = [...this.memory.entries()];
    if (this.store) {
      try {
        const stored = (await entries(this.store)) as [string, T][];
        const map = new Map(stored);
        for (const [k, v] of this.memory) map.set(k, v);
        all = [...map.entries()];
      } catch {
        /* use memory */
      }
    }
    return all.filter(([k]) => String(k).startsWith(prefix)).sort(([a], [b]) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  }
}

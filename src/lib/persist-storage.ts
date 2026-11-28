import { StateStorage } from "zustand/middleware";

/**
 * localStorage storage that moves data from renamed keys over once.
 * Used when a persist key changed (volna-* -> uplayer-*) so users keep
 * their likes, playlists and settings instead of starting empty.
 */
export function renamedKeyStorage(name: string, oldNames: string[]): StateStorage {
  return {
    getItem: (key) => {
      const fresh = window.localStorage.getItem(key);
      if (fresh !== null) return fresh;
      for (const old of oldNames) {
        const legacy = window.localStorage.getItem(old);
        if (legacy !== null) {
          window.localStorage.setItem(key, legacy);
          window.localStorage.removeItem(old);
          return legacy;
        }
      }
      return null;
    },
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  };
}

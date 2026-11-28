"use client";

import { create } from "zustand";
import type { ArtistInfo } from "@/components/uplayer/artist-sheet";

/**
 * Global artist-card opener — lets any screen (track actions, full player,
 * library…) show the artist page, not only the search tab.
 */
interface ArtistViewState {
  artist: ArtistInfo | null;
  open: (a: ArtistInfo) => void;
  close: () => void;
}

export const useArtistView = create<ArtistViewState>((set) => ({
  artist: null,
  open: (artist) => set({ artist }),
  close: () => set({ artist: null }),
}));

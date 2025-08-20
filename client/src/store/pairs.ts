import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface PairsStore {
  watchlist: string[];
  addToWatchlist: (pairId: string) => void;
  removeFromWatchlist: (pairId: string) => void;
  isWatched: (pairId: string) => boolean;
  clearWatchlist: () => void;
  lastFetchedAt: number;
  updateLastFetched: () => void;
}

export const usePairsStore = create<PairsStore>()(
  persist(
    (set, get) => ({
      watchlist: [],
      lastFetchedAt: 0,
      addToWatchlist: (pairId) =>
        set((state) => ({
          watchlist: Array.from(new Set([...state.watchlist, pairId]))
        })),
      removeFromWatchlist: (pairId) =>
        set((state) => ({
          watchlist: state.watchlist.filter((id) => id !== pairId)
        })),
      isWatched: (pairId) => get().watchlist.includes(pairId),
      clearWatchlist: () => set({ watchlist: [] }),
      updateLastFetched: () => set({ lastFetchedAt: Date.now() }),
    }),
    {
      name: 'degen-side-pairs',
      version: 1,
    }
  )
);

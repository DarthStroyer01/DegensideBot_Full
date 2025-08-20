import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AppSettings } from '@/types';

interface SettingsStore {
  settings: AppSettings;
  updateSettings: (updates: Partial<AppSettings>) => void;
  resetSettings: () => void;
}

const defaultSettings: AppSettings = {
  apiBaseUrl: 'http://localhost:5000/api',
  wsUrl: 'ws://localhost:5000/ws',
  dataSource: 'MOCK',
  dexscreenerBase: 'https://api.dexscreener.com',
  theme: 'dark',
  timezone: 'UTC',
  precision: 4,
  persistSettings: true,
};

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      settings: defaultSettings,
      updateSettings: (updates) =>
        set((state) => ({
          settings: { ...state.settings, ...updates }
        })),
      resetSettings: () => set({ settings: defaultSettings }),
    }),
    {
      name: 'degen-side-settings',
      version: 1,
    }
  )
);

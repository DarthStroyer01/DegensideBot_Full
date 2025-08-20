import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { RiskConfig } from '@/types';

interface RiskStore {
  config: RiskConfig;
  updateConfig: (updates: Partial<RiskConfig>) => void;
  resetConfig: () => void;
  isDirty: boolean;
  setDirty: (dirty: boolean) => void;
}

const defaultRiskConfig: RiskConfig = {
  maxInventoryPctPerToken: 15,
  minEdgeBps: 5,
  atrMinPct: 0.01,
  midMoveBps: 10,
  quoteTtlMs: 5000,
  nLosses: 3,
  cooldownMin: 10,
  cancelAckMs: 1000,
  throughBps: 20,
  dailyLossCapPct: 5,
  flattenOnCap: true,
  rugKillPct: 15,
  rugWindowMin: 5,
};

export const useRiskStore = create<RiskStore>()(
  persist(
    (set) => ({
      config: defaultRiskConfig,
      isDirty: false,
      updateConfig: (updates) =>
        set((state) => ({
          config: { ...state.config, ...updates },
          isDirty: true,
        })),
      resetConfig: () => 
        set({ 
          config: defaultRiskConfig, 
          isDirty: false 
        }),
      setDirty: (dirty) => set({ isDirty: dirty }),
    }),
    {
      name: 'degen-side-risk',
      version: 1,
    }
  )
);

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { DynamicColorSeed, ThemeMode } from '@/theme/design-tokens';

type ToggleKey =
  | 'chargingNotifications'
  | 'promotions'
  | 'reservationAlerts'
  | 'favoriteStationAlerts'
  | 'emailReceipts'
  | 'dataSaver';

interface PreferencesState {
  themeMode: ThemeMode;
  dynamicColorSeed: DynamicColorSeed;
  hideCableReminder: boolean;
  chargingNotifications: boolean;
  promotions: boolean;
  reservationAlerts: boolean;
  favoriteStationAlerts: boolean;
  emailReceipts: boolean;
  dataSaver: boolean;
  setThemeMode: (mode: ThemeMode) => void;
  setDynamicColorSeed: (seed: DynamicColorSeed) => void;
  setHideCableReminder: (value: boolean) => void;
  toggle: (key: ToggleKey) => void;
  reset: () => void;
}

const initialPreferences = {
  themeMode: 'system' as const,
  dynamicColorSeed: 'solis' as const,
  hideCableReminder: false,
  chargingNotifications: true,
  promotions: false,
  reservationAlerts: true,
  favoriteStationAlerts: true,
  emailReceipts: true,
  dataSaver: false,
};

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      ...initialPreferences,
      setThemeMode: (themeMode) => set({ themeMode }),
      setDynamicColorSeed: (dynamicColorSeed) => set({ dynamicColorSeed }),
      setHideCableReminder: (hideCableReminder) => set({ hideCableReminder }),
      toggle: (key) => set((state) => ({ [key]: !state[key] })),
      reset: () => set(initialPreferences),
    }),
    {
      name: 'solis-preferences',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);

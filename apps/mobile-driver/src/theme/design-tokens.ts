import type { ViewStyle } from 'react-native';

import { elevation, type ElevationLevel } from '@solis/design-tokens';

export * from '@solis/design-tokens';

export const shadows: Record<ElevationLevel, ViewStyle> = {
  level0: {},
  level1: {
    elevation: elevation.level1,
    shadowColor: '#041B46',
    shadowOffset: { height: 1, width: 0 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
  },
  level2: {
    elevation: elevation.level2,
    shadowColor: '#041B46',
    shadowOffset: { height: 3, width: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
  },
  level3: {
    elevation: elevation.level3,
    shadowColor: '#041B46',
    shadowOffset: { height: 6, width: 0 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
  },
  level4: {
    elevation: elevation.level4,
    shadowColor: '#041B46',
    shadowOffset: { height: 9, width: 0 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
  },
  level5: {
    elevation: elevation.level5,
    shadowColor: '#041B46',
    shadowOffset: { height: 12, width: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 26,
  },
};

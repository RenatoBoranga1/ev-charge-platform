import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';

import { messages } from '@/i18n/pt-BR';
import { useAppTheme } from '@/theme/ThemeProvider';

const tabIcons = {
  dashboard: 'grid-outline',
  stations: 'location-outline',
  charge: 'flash',
  vehicles: 'car-sport-outline',
  profile: 'person-outline',
} as const;

export default function TabsLayout() {
  const { colors, shadows } = useAppTheme();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: styles.label,
        tabBarHideOnKeyboard: true,
        tabBarStyle: [
          styles.bar,
          shadows.level3,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            height: Platform.OS === 'ios' ? 90 : 78,
          },
        ],
      }}
    >
      {Object.entries(tabIcons).map(([name, icon]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: messages.tabs[name as keyof typeof messages.tabs],
            tabBarIcon: ({ color, size, focused }) =>
              name === 'charge' ? (
                <View
                  style={[
                    styles.chargeIcon,
                    shadows.level3,
                    {
                      backgroundColor: focused ? colors.primary : colors.energySurface,
                      borderColor: colors.surface,
                    },
                  ]}
                >
                  <Ionicons
                    name={icon}
                    color={focused ? colors.onPrimary : colors.primary}
                    size={28}
                  />
                </View>
              ) : (
                <Ionicons name={icon} color={color} size={size} />
              ),
          }}
        />
      ))}
      <Tabs.Screen name="history" options={{ href: null }} />
      <Tabs.Screen name="trips" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: 0,
    paddingTop: 9,
  },
  label: { fontSize: 10, fontWeight: '800', paddingBottom: 3 },
  chargeIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -20,
  },
});

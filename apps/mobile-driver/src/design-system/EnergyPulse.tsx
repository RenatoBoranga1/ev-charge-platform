import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAppTheme } from '@/theme/ThemeProvider';

interface EnergyPulseProps {
  label: string;
  progress: number;
  size?: number;
  supportingText?: string;
}

export function EnergyPulse({
  label,
  progress,
  size = 220,
  supportingText,
}: EnergyPulseProps) {
  const { colors, motion, typeScale } = useAppTheme();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [pulse] = useState(() => new Animated.Value(0));
  const normalizedProgress = Math.min(100, Math.max(0, progress));

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(0.35);
      return undefined;
    }
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          duration: motion.durationPulse / 2,
          toValue: 1,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          duration: motion.durationPulse / 2,
          toValue: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [motion.durationPulse, pulse, reduceMotion]);

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.06] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.52, 0.16] });

  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${Math.round(normalizedProgress)} por cento${supportingText ? `. ${supportingText}` : ''}`}
      accessibilityRole="progressbar"
      accessibilityValue={{ max: 100, min: 0, now: normalizedProgress }}
      style={[styles.root, { height: size, width: size }]}
    >
      <Animated.View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.outerRing,
          {
            borderColor: colors.energyGlow,
            borderRadius: size / 2,
            opacity: ringOpacity,
            transform: [{ scale: ringScale }],
          },
        ]}
      />
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.middleRing,
          {
            backgroundColor: colors.energySurface,
            borderColor: colors.energyHighlight,
            borderRadius: size / 2,
          },
        ]}
      >
        <View
          style={[
            styles.innerRing,
            {
              backgroundColor: colors.energyBackground,
              borderColor: colors.energyPositive,
              borderRadius: size / 2,
            },
          ]}
        >
          <Text style={[typeScale.displaySmall, styles.value, { color: '#FFFFFF' }]}>
            {Math.round(normalizedProgress)}%
          </Text>
          <Text style={[typeScale.labelMedium, { color: colors.energyGlow }]}>{label}</Text>
          {supportingText ? (
            <Text numberOfLines={2} style={[styles.supporting, { color: '#DDEEFF' }]}>
              {supportingText}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center' },
  outerRing: { bottom: 0, borderWidth: 2, left: 0, position: 'absolute', right: 0, top: 0 },
  middleRing: {
    alignItems: 'center',
    borderWidth: 2,
    height: '86%',
    justifyContent: 'center',
    width: '86%',
  },
  innerRing: {
    alignItems: 'center',
    borderWidth: 2,
    height: '82%',
    justifyContent: 'center',
    paddingHorizontal: 18,
    width: '82%',
  },
  supporting: { fontSize: 12, lineHeight: 17, marginTop: 6, textAlign: 'center' },
  value: { fontWeight: '900', letterSpacing: -1.2 },
});

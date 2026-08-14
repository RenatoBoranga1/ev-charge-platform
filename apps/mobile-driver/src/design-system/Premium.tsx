import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useAppTheme } from '@/theme/ThemeProvider';

interface SectionHeaderProps {
  actionLabel?: string;
  onAction?: () => void;
  supportingText?: string;
  title: string;
}

export function SectionHeader({ actionLabel, onAction, supportingText, title }: SectionHeaderProps) {
  const { colors, typeScale } = useAppTheme();
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionCopy}>
        <Text accessibilityRole="header" style={[typeScale.titleMedium, { color: colors.text }]}>
          {title}
        </Text>
        {supportingText ? (
          <Text style={[typeScale.bodySmall, { color: colors.textMuted }]}>{supportingText}</Text>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={6}
          onPress={onAction}
          style={({ pressed }) => [styles.sectionAction, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Text style={[typeScale.labelMedium, { color: colors.primary }]}>{actionLabel}</Text>
          <Ionicons color={colors.primary} name="chevron-forward" size={16} />
        </Pressable>
      ) : null}
    </View>
  );
}

interface MetricTileProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  style?: ViewStyle;
  tone?: 'energy' | 'positive' | 'solar' | 'primary';
  trend?: string;
  value: string;
}

export function MetricTile({ icon, label, style, tone = 'primary', trend, value }: MetricTileProps) {
  const { colors, radii, typeScale } = useAppTheme();
  const toneColor =
    tone === 'energy'
      ? colors.energyHighlight
      : tone === 'positive'
        ? colors.energyPositive
        : tone === 'solar'
          ? colors.energySolar
          : colors.primary;
  return (
    <View
      accessibilityLabel={`${label}: ${value}${trend ? `. ${trend}` : ''}`}
      style={[
        styles.metric,
        { backgroundColor: colors.surface, borderColor: colors.glassBorder, borderRadius: radii.lg },
        style,
      ]}
    >
      <View style={[styles.metricIcon, { backgroundColor: `${toneColor}18` }]}>
        <Ionicons color={toneColor} name={icon} size={19} />
      </View>
      <Text style={[typeScale.numericSmall, { color: colors.text }]}>{value}</Text>
      <Text style={[typeScale.bodySmall, { color: colors.textMuted }]}>{label}</Text>
      {trend ? <Text style={[styles.trend, { color: colors.energyPositive }]}>{trend}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  metric: { borderWidth: StyleSheet.hairlineWidth, flex: 1, gap: 4, minWidth: 140, padding: 14 },
  metricIcon: { alignItems: 'center', borderRadius: 12, height: 34, justifyContent: 'center', marginBottom: 4, width: 34 },
  sectionAction: { alignItems: 'center', flexDirection: 'row', minHeight: 48, paddingLeft: 12 },
  sectionCopy: { flex: 1, gap: 2 },
  sectionHeader: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 48 },
  trend: { fontSize: 11, fontWeight: '800', marginTop: 2 },
});

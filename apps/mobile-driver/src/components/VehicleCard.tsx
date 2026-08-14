import { Ionicons } from '@expo/vector-icons';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { AppCard } from './AppCard';
import { ConnectorBadge } from './ConnectorBadge';
import { maskLicensePlate, vehicleStatusLabel, vehicleTypeLabel } from '@/garage/vehicle-catalog';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { Vehicle } from '@/types/domain';

interface VehicleCardProps {
  onPress: () => void;
  selected?: boolean;
  vehicle: Vehicle;
}

export function VehicleCard({ vehicle, selected = false, onPress }: VehicleCardProps) {
  const { colors, radii, shadows, typeScale } = useAppTheme();
  const plate = maskLicensePlate(vehicle.licensePlate);
  const featured = vehicle.isDefault;
  const foreground = featured ? '#FFFFFF' : colors.text;
  const muted = featured ? '#DDEEFF' : colors.textMuted;

  return (
    <Pressable
      accessibilityHint="Abre os detalhes do veículo"
      accessibilityLabel={`${vehicle.nickname}, ${vehicle.brand} ${vehicle.model}, ${vehicleStatusLabel(vehicle.status)}${featured ? ', veículo principal' : ''}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
    >
      <AppCard
        style={[
          styles.card,
          featured ? shadows.level3 : undefined,
          {
            backgroundColor: featured ? colors.energySurface : colors.surface,
            borderColor: selected ? colors.energyGlow : featured ? colors.energyHighlight : colors.border,
            borderRadius: radii.xl,
            borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
          },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.copy}>
            <View style={styles.titleRow}>
              <Text style={[typeScale.titleLarge, { color: foreground }]}>{vehicle.nickname}</Text>
              {featured ? <View style={[styles.defaultBadge, { backgroundColor: colors.energyHighlight }]}><Text style={styles.defaultLabel}>Principal</Text></View> : null}
            </View>
            <Text style={[typeScale.bodySmall, { color: muted }]}>{vehicle.brand} {vehicle.model}{vehicle.year ? ` · ${vehicle.year}` : ''}</Text>
          </View>
          <Ionicons color={featured ? colors.energyGlow : colors.primary} name="chevron-forward" size={23} />
        </View>

        <View style={styles.vehicleBody}>
          <View style={[styles.image, { backgroundColor: featured ? colors.energyBackground : colors.elevatedSurface }]}>
            {vehicle.imageUrl ? <Image accessibilityIgnoresInvertColors resizeMode="cover" source={{ uri: vehicle.imageUrl }} style={StyleSheet.absoluteFill} /> : <Ionicons name="car-sport" size={58} color={featured ? '#FFFFFF' : colors.primary} />}
          </View>
          <View style={styles.stats}>
            {vehicle.estimatedRangeKm ? (
              <View><Text style={[typeScale.numericMedium, { color: foreground }]}>{vehicle.estimatedRangeKm} km</Text><Text style={[typeScale.bodySmall, { color: muted }]}>autonomia estimada</Text></View>
            ) : null}
            <View><Text style={[typeScale.numericSmall, { color: foreground }]}>{vehicle.batteryCapacityKwh} kWh</Text><Text style={[typeScale.bodySmall, { color: muted }]}>capacidade</Text></View>
          </View>
        </View>

        <View style={styles.badges}>{vehicle.supportedPlugTypes.map((plugType) => <ConnectorBadge key={plugType} plugType={plugType} />)}</View>
        <Text style={[styles.meta, { color: muted }]}>{vehicleTypeLabel(vehicle.vehicleType)} · {vehicleStatusLabel(vehicle.status)}</Text>
        {plate ? <Text style={[styles.plate, { color: muted }]}>Placa {plate}</Text> : null}
      </AppCard>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  card: { overflow: 'hidden', padding: 20 },
  copy: { flex: 1, gap: 3 },
  defaultBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  defaultLabel: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  header: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  image: { alignItems: 'center', borderRadius: 22, height: 112, justifyContent: 'center', overflow: 'hidden', width: '50%' },
  meta: { fontSize: 12, lineHeight: 18, marginTop: 12 },
  plate: { fontSize: 12, fontWeight: '700', marginTop: 5 },
  stats: { flex: 1, gap: 15 },
  titleRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  vehicleBody: { alignItems: 'center', flexDirection: 'row', gap: 16, marginTop: 18 },
});

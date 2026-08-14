import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppCard } from '@/components/AppCard';
import { AppTextField } from '@/components/AppTextField';
import { EmptyState, ErrorState } from '@/components/AsyncState';
import { FilterChip } from '@/components/FilterChip';
import { BrandMark, MetricTile, Skeleton, Tag } from '@/design-system';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { ChargingHistoryItem, DashboardData, DashboardQuery } from '@/types/domain';
import { formatCurrency, formatDateTime, formatDuration } from '@/utils/format';

import { customPeriodQuery, type DashboardPeriodPreset } from './periods';

export function DashboardHeader({ name, onNotifications }: { name: string; onNotifications?: () => void }) {
  const { colors, shadows, typeScale } = useAppTheme();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  return (
    <View style={styles.dashboardHeader}>
      <View style={styles.headerBrand}>
        <BrandMark compact />
        <View>
          <View style={styles.greetingRow}>
            <Text style={[typeScale.titleMedium, { color: colors.text }]}>{greeting}, </Text>
            <Text style={[typeScale.titleMedium, { color: colors.text }]}>{name}</Text>
            <Text style={[typeScale.titleMedium, { color: colors.text }]}>!</Text>
          </View>
          <Text style={[typeScale.bodySmall, { color: colors.textMuted }]}>Sua mobilidade, nossa energia.</Text>
        </View>
      </View>
      {onNotifications ? (
        <Pressable
          accessibilityLabel="Abrir notificações"
          accessibilityRole="button"
          onPress={onNotifications}
          style={({ pressed }) => [
            styles.notification,
            shadows.level1,
            { backgroundColor: colors.surface, borderColor: colors.glassBorder, opacity: pressed ? 0.72 : 1 },
          ]}
        >
          <Ionicons color={colors.primary} name="notifications-outline" size={22} />
          <View style={[styles.notificationDot, { backgroundColor: colors.energySolar }]} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function DashboardGreeting({ name }: { name: string }) {
  return <DashboardHeader name={name} />;
}

interface PeriodSelectorProps {
  onChange(preset: DashboardPeriodPreset, query?: DashboardQuery): void;
  selected: DashboardPeriodPreset;
}

export function DashboardPeriodSelector({ onChange, selected }: PeriodSelectorProps) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | undefined>();

  const applyCustom = () => {
    try {
      onChange('CUSTOM', customPeriodQuery(from, to));
      setError(undefined);
    } catch (periodError: unknown) {
      setError(periodError instanceof Error ? periodError.message : 'Período inválido.');
    }
  };

  return (
    <View accessibilityLabel="Selecionar período do dashboard" style={styles.gap}>
      <View style={styles.chips}>
        <FilterChip label="Mês atual" onPress={() => onChange('CURRENT_MONTH')} selected={selected === 'CURRENT_MONTH'} />
        <FilterChip label="7 dias" onPress={() => onChange('LAST_7_DAYS')} selected={selected === 'LAST_7_DAYS'} />
        <FilterChip label="30 dias" onPress={() => onChange('LAST_30_DAYS')} selected={selected === 'LAST_30_DAYS'} />
        <FilterChip label="Personalizado" onPress={() => onChange('CUSTOM')} selected={selected === 'CUSTOM'} />
      </View>
      {selected === 'CUSTOM' ? (
        <View style={styles.customPeriod}>
          <AppTextField error={error} label="Data inicial" onChangeText={setFrom} placeholder="AAAA-MM-DD" value={from} />
          <AppTextField label="Data final" onChangeText={setTo} placeholder="AAAA-MM-DD" value={to} />
          <AppButton accessibilityHint="Atualiza os indicadores usando o intervalo informado" label="Aplicar período" onPress={applyCustom} variant="outline" />
        </View>
      ) : null}
    </View>
  );
}

export function PrimaryVehicleSummary({ vehicle }: { vehicle: DashboardData['primaryVehicle'] }) {
  const { colors, radii, shadows, typeScale } = useAppTheme();
  if (!vehicle) {
    return (
      <AppCard accessibilityLabel="Nenhum veículo principal definido">
        <Text style={[typeScale.titleMedium, { color: colors.text }]}>Veículo principal</Text>
        <Text style={[typeScale.bodyMedium, { color: colors.textMuted }]}>Defina um veículo principal na garagem.</Text>
      </AppCard>
    );
  }
  return (
    <View
      accessibilityLabel={`Veículo principal ${vehicle.nickname}, ${vehicle.brand} ${vehicle.model}, bateria de ${vehicle.batteryCapacityKwh} quilowatt-hora`}
      style={[styles.vehicleHero, shadows.level3, { backgroundColor: colors.energySurface, borderRadius: radii.xl }]}
    >
      <View style={styles.vehicleHeroHeader}>
        <View style={styles.flex}>
          <Text style={[typeScale.labelMedium, { color: colors.energyGlow }]}>VEÍCULO PRINCIPAL</Text>
          <Text style={[typeScale.titleLarge, styles.vehicleName, { color: '#FFFFFF' }]}>{vehicle.nickname}</Text>
          <Text style={[typeScale.bodySmall, { color: '#DDEEFF' }]}>{vehicle.brand} {vehicle.model}{vehicle.year ? ` · ${vehicle.year}` : ''}</Text>
        </View>
        <Tag label="Principal" tone="success" />
      </View>
      <View style={styles.vehicleHeroBody}>
        <View>
          <Text style={[typeScale.numericLarge, { color: '#FFFFFF' }]}>{vehicle.batteryCapacityKwh}</Text>
          <Text style={[typeScale.bodySmall, { color: '#DDEEFF' }]}>kWh de capacidade</Text>
        </View>
        <View style={[styles.vehicleIcon, { backgroundColor: colors.energyHighlight }]}>
          <Ionicons color="#FFFFFF" name="car-sport" size={52} />
        </View>
      </View>
      <View style={styles.connectorRow}>
        {vehicle.connectorTypes.map((connector) => <Tag key={connector} label={connector.toUpperCase()} tone="neutral" />)}
      </View>
    </View>
  );
}

function SummaryCard({ icon, label, tone, value }: { icon: keyof typeof Ionicons.glyphMap; label: string; tone?: 'energy' | 'positive' | 'solar' | 'primary'; value: string }) {
  return <MetricTile icon={icon} label={label} value={value} {...(tone ? { tone } : {})} />;
}

export function MonthlySummaryCard({ value }: { value: number }) {
  return <SummaryCard icon="calendar-outline" label="Sessões" value={String(value)} />;
}
export function EnergySummaryCard({ value }: { value: number }) {
  return <SummaryCard icon="flash" label="Energia" tone="energy" value={`${value.toFixed(2)} kWh`} />;
}
export function SessionsSummaryCard({ value }: { value: number }) {
  return <SummaryCard icon="time-outline" label="Tempo de recarga" value={formatDuration(value)} />;
}
export function SavingsSummaryCard({ value }: { value: number | null }) {
  return value === null ? null : <SummaryCard icon="wallet-outline" label="Economia estimada" tone="positive" value={formatCurrency(value)} />;
}
export function Co2SummaryCard({ value }: { value: number | null }) {
  return value === null ? null : <SummaryCard icon="leaf-outline" label="CO₂ evitado estimado" tone="positive" value={`${value.toFixed(2)} kg`} />;
}

export function LastChargingSessionCard({ session, onPress }: { onPress(): void; session: ChargingHistoryItem }) {
  const { colors, typeScale } = useAppTheme();
  return (
    <AppCard accessibilityLabel={`Última recarga em ${session.station.name}, ${session.energyKwh} quilowatt-hora`} onPress={onPress}>
      <View style={styles.row}>
        <View style={[styles.sessionIcon, { backgroundColor: colors.primaryContainer }]}><Ionicons color={colors.primary} name="flash" size={22} /></View>
        <View style={styles.flex}>
          <Text style={[typeScale.labelMedium, { color: colors.textMuted }]}>ÚLTIMA RECARGA</Text>
          <Text style={[typeScale.titleMedium, { color: colors.text }]}>{session.station.name}</Text>
          <Text style={[typeScale.bodySmall, { color: colors.textMuted }]}>{formatDateTime(session.startedAt)} · {session.energyKwh.toFixed(2)} kWh</Text>
        </View>
        <Ionicons color={colors.primary} name="arrow-forward-circle" size={30} />
      </View>
    </AppCard>
  );
}

export function FavoriteStationCard({ station }: { station: DashboardData['mostUsedStation'] }) {
  const { colors, typeScale } = useAppTheme();
  if (!station) return null;
  return (
    <AppCard accessibilityLabel={`Estação mais utilizada ${station.name}, ${station.sessionCount} sessões`}>
      <View style={styles.row}>
        <Ionicons color={colors.energyPositive} name="location" size={25} />
        <View style={styles.flex}>
          <Text style={[typeScale.labelMedium, { color: colors.textMuted }]}>ESTAÇÃO FREQUENTE</Text>
          <Text style={[typeScale.titleMedium, { color: colors.text }]}>{station.name}</Text>
          <Text style={[typeScale.bodySmall, { color: colors.textMuted }]}>{station.city ? `${station.city} · ` : ''}{station.sessionCount} sessões · {station.energyKwh.toFixed(2)} kWh</Text>
        </View>
      </View>
    </AppCard>
  );
}

const quickActionItems = [
  ['Mapa', 'location-outline'], ['Histórico', 'time-outline'], ['Garagem', 'car-sport-outline'], ['Iniciar recarga', 'flash'],
] as const;

export function QuickActions({ onCharge, onGarage, onHistory, onMap }: { onCharge(): void; onGarage(): void; onHistory(): void; onMap(): void }) {
  const { colors, radii, typeScale } = useAppTheme();
  const handlers = [onMap, onHistory, onGarage, onCharge];
  return (
    <View accessibilityLabel="Ações rápidas" style={styles.quickActions}>
      {quickActionItems.map(([label, icon], index) => (
        <Pressable
          accessibilityRole="button"
          key={label}
          onPress={handlers[index]}
          style={({ pressed }) => [styles.quickAction, { backgroundColor: index === 3 ? colors.primary : colors.surface, borderColor: colors.glassBorder, borderRadius: radii.lg, opacity: pressed ? 0.72 : 1 }]}
        >
          <Ionicons color={index === 3 ? colors.onPrimary : colors.primary} name={icon} size={21} />
          <Text style={[typeScale.labelMedium, { color: index === 3 ? colors.onPrimary : colors.text }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function DashboardSkeleton() {
  return <View accessibilityLabel="Carregando dashboard" style={styles.gap}><Skeleton height={78} /><Skeleton height={190} /><View style={styles.summaryGrid}><Skeleton height={126} width="48%" /><Skeleton height={126} width="48%" /></View><Skeleton height={120} /></View>;
}
export function DashboardEmptyState({ onMap }: { onMap(): void }) {
  return <EmptyState actionLabel="Encontrar uma estação" message="Quando você concluir uma recarga, os indicadores aparecerão aqui." onAction={onMap} title="Seu dashboard está pronto" />;
}
export function DashboardErrorState({ message, onRetry }: { message: string; onRetry(): void }) {
  return <ErrorState actionLabel="Tentar novamente" message={message} onAction={onRetry} title="Não foi possível carregar o dashboard" />;
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  connectorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  customPeriod: { gap: 10 },
  dashboardHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  flex: { flex: 1 },
  gap: { gap: 14 },
  greetingRow: { flexDirection: 'row' },
  headerBrand: { gap: 8 },
  notification: { alignItems: 'center', borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, height: 48, justifyContent: 'center', width: 48 },
  notificationDot: { borderRadius: 4, height: 8, position: 'absolute', right: 10, top: 10, width: 8 },
  quickAction: { alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, flex: 1, gap: 7, justifyContent: 'center', minHeight: 78, minWidth: 72, padding: 10 },
  quickActions: { flexDirection: 'row', gap: 8 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  sessionIcon: { alignItems: 'center', borderRadius: 16, height: 48, justifyContent: 'center', width: 48 },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  vehicleHero: { overflow: 'hidden', padding: 20 },
  vehicleHeroBody: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
  vehicleHeroHeader: { alignItems: 'flex-start', flexDirection: 'row', gap: 12 },
  vehicleIcon: { alignItems: 'center', borderRadius: 42, height: 84, justifyContent: 'center', width: 84 },
  vehicleName: { marginBottom: 2, marginTop: 5 },
});

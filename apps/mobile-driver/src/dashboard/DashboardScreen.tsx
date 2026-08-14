import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api';
import { useAuth } from '@/auth/AuthProvider';
import { Screen } from '@/components/Screen';
import { MetricTile, SectionHeader } from '@/design-system';
import { dashboardKeys } from '@/history/query-keys';
import type { DashboardQuery } from '@/types/domain';
import { formatMoney } from '@/utils/format';

import {
  Co2SummaryCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardHeader,
  DashboardPeriodSelector,
  DashboardSkeleton,
  EnergySummaryCard,
  FavoriteStationCard,
  LastChargingSessionCard,
  MonthlySummaryCard,
  PrimaryVehicleSummary,
  QuickActions,
  SavingsSummaryCard,
  SessionsSummaryCard,
} from './DashboardComponents';
import { dashboardPeriodQuery, type DashboardPeriodPreset, periodLabel } from './periods';

export function DashboardScreen() {
  const { user } = useAuth();
  const userId = user?.id ?? 'anonymous';
  const [preset, setPreset] = useState<DashboardPeriodPreset>('CURRENT_MONTH');
  const [periodQuery, setPeriodQuery] = useState<DashboardQuery>(() =>
    dashboardPeriodQuery('CURRENT_MONTH'),
  );
  const stableQuery = useMemo(() => periodQuery, [periodQuery]);
  const dashboard = useQuery({
    enabled: Boolean(user),
    queryFn: ({ signal }) => api.dashboard.get(stableQuery, signal),
    queryKey: dashboardKeys.detail(userId, stableQuery),
    retry: 2,
  });

  const changePeriod = (selected: DashboardPeriodPreset, custom?: DashboardQuery) => {
    setPreset(selected);
    if (custom) setPeriodQuery(custom);
    else if (selected !== 'CUSTOM') {
      setPeriodQuery(dashboardPeriodQuery(selected));
    }
  };

  if (dashboard.isLoading) {
    return (
      <Screen>
        <DashboardSkeleton />
      </Screen>
    );
  }
  if (dashboard.isError) {
    return (
      <Screen>
        <DashboardErrorState
          message={dashboard.error.message}
          onRetry={() => void dashboard.refetch()}
        />
      </Screen>
    );
  }
  const data = dashboard.data;
  if (!data) return null;

  return (
    <Screen contentStyle={styles.content}>
      <DashboardHeader name={data.driver.firstName} onNotifications={() => router.push('/(tabs)/profile/notifications' as never)} />
      <PrimaryVehicleSummary vehicle={data.primaryVehicle} />
      <SectionHeader actionLabel="Ver histórico" onAction={() => router.push('/(tabs)/history')} supportingText={periodLabel(data.period)} title="Seu desempenho" />
      <DashboardPeriodSelector onChange={changePeriod} selected={preset} />
      {data.summary.totalSessions === 0 ? (
        <DashboardEmptyState onMap={() => router.push('/(tabs)/stations')} />
      ) : (
        <>
          <View style={styles.grid}>
            <MonthlySummaryCard value={data.summary.totalSessions} />
            <EnergySummaryCard value={data.summary.totalEnergyKwh} />
            <SessionsSummaryCard value={data.summary.totalDurationSeconds} />
            {data.summary.totalCost && data.summary.currency ? (
              <MetricTile icon="cash-outline" label="Custo total" tone="solar" value={formatMoney(data.summary.totalCost, data.summary.currency)} />
            ) : null}
            <SavingsSummaryCard value={data.summary.estimatedSavings} />
            <Co2SummaryCard value={data.summary.avoidedCo2Kg} />
          </View>
          <SectionHeader title="Atividade recente" />
          {data.lastSession ? (
            <LastChargingSessionCard
              onPress={() =>
                router.push({
                  params: { sessionId: data.lastSession!.id },
                  pathname: '/(tabs)/history/[sessionId]',
                })
              }
              session={data.lastSession}
            />
          ) : null}
          <FavoriteStationCard station={data.mostUsedStation} />
        </>
      )}
      <QuickActions
        onCharge={() => router.push('/(tabs)/charge')}
        onGarage={() => router.push('/(tabs)/vehicles')}
        onHistory={() => router.push('/(tabs)/history')}
        onMap={() => router.push('/(tabs)/stations')}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16, paddingBottom: 28 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
});

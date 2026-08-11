import { useMutation, useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/api';
import { AppButton } from '@/components/AppButton';
import { AppCard } from '@/components/AppCard';
import { AppHeader } from '@/components/AppHeader';
import { ErrorState, LoadingState } from '@/components/AsyncState';
import { FilterChip } from '@/components/FilterChip';
import { Screen } from '@/components/Screen';
import { useAppTheme } from '@/theme/ThemeProvider';
import { formatDateTime } from '@/utils/format';

const startOptions = [30, 60, 120, 24 * 60] as const;
const durationOptions = [30, 60, 120] as const;

function newIdempotencyKey(): string {
  return `mobile-reservation-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function ReserveStationScreen() {
  const { stationId } = useLocalSearchParams<{ stationId: string }>();
  const { colors } = useAppTheme();
  const [connectorId, setConnectorId] = useState<string | null>(null);
  const [startInMinutes, setStartInMinutes] = useState<(typeof startOptions)[number]>(60);
  const [durationMinutes, setDurationMinutes] = useState<(typeof durationOptions)[number]>(60);
  const stationQuery = useQuery({
    enabled: Boolean(stationId),
    queryFn: () => api.stations.getById(stationId),
    queryKey: ['station', stationId],
  });
  const vehiclesQuery = useQuery({
    queryFn: () => api.vehicles.list({ status: 'ACTIVE' }),
    queryKey: ['vehicles', 'reservation'],
  });
  const availableConnectors =
    stationQuery.data?.connectors.filter((connector) => connector.status === 'AVAILABLE') ?? [];
  const mutation = useMutation({
    mutationFn: (schedule: { connectorId: string; endsAt: string; startsAt: string }) => {
      const vehicle = vehiclesQuery.data?.find((candidate) => candidate.isDefault);
      return api.reservations.create({
        connectorId: schedule.connectorId,
        endsAt: schedule.endsAt,
        idempotencyKey: newIdempotencyKey(),
        startsAt: schedule.startsAt,
        ...(vehicle ? { vehicleId: vehicle.id } : {}),
      });
    },
  });

  if (stationQuery.isLoading) {
    return <Screen><LoadingState title="Verificando agenda" /></Screen>;
  }
  if (stationQuery.isError || !stationQuery.data) {
    return (
      <Screen>
        <ErrorState
          actionLabel="Tentar novamente"
          onAction={() => void stationQuery.refetch()}
          title="Nao foi possivel reservar"
        />
      </Screen>
    );
  }

  if (mutation.data) {
    return (
      <Screen>
        <AppHeader title="Reserva confirmada" />
        <AppCard>
          <Text accessibilityRole="header" style={[styles.successTitle, { color: colors.success }]}>
            Seu horario esta protegido
          </Text>
          <Text style={[styles.body, { color: colors.text }]}>{mutation.data.station.name}</Text>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            {mutation.data.connector.plugType} - {mutation.data.connector.code}
          </Text>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            {formatDateTime(mutation.data.startsAt)} ate {formatDateTime(mutation.data.endsAt)}
          </Text>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            Chegue ate {formatDateTime(mutation.data.arrivalDeadlineAt)} para evitar no-show.
          </Text>
        </AppCard>
        <AppButton label="Ver minhas reservas" onPress={() => router.replace('/(tabs)/profile/reservations')} />
        <AppButton label="Voltar ao mapa" variant="outline" onPress={() => router.replace('/(tabs)/stations')} />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppHeader canGoBack title="Reservar recarga" subtitle={stationQuery.data.name} />
      <AppCard>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Conector</Text>
        <View style={styles.chips}>
          {availableConnectors.map((connector) => (
            <FilterChip
              key={connector.id}
              label={`${connector.plugType} - ${connector.maximumPowerKw} kW`}
              onPress={() => setConnectorId(connector.id)}
              selected={(connectorId ?? availableConnectors[0]?.id) === connector.id}
            />
          ))}
        </View>
      </AppCard>
      <AppCard>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Inicio</Text>
        <View style={styles.chips}>
          {startOptions.map((minutes) => (
            <FilterChip
              key={minutes}
              label={minutes === 24 * 60 ? 'Amanha' : `Em ${minutes} min`}
              onPress={() => setStartInMinutes(minutes)}
              selected={startInMinutes === minutes}
            />
          ))}
        </View>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Duracao</Text>
        <View style={styles.chips}>
          {durationOptions.map((minutes) => (
            <FilterChip
              key={minutes}
              label={`${minutes} min`}
              onPress={() => setDurationMinutes(minutes)}
              selected={durationMinutes === minutes}
            />
          ))}
        </View>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          O veiculo principal sera vinculado automaticamente quando disponivel.
        </Text>
      </AppCard>
      {mutation.error ? (
        <Text accessibilityRole="alert" style={{ color: colors.danger }}>
          {mutation.error.message}
        </Text>
      ) : null}
      <AppButton
        disabled={availableConnectors.length === 0}
        label="Confirmar reserva"
        loading={mutation.isPending}
        onPress={() => {
          const selected = connectorId ?? availableConnectors[0]?.id;
          if (!selected) return;
          const startsAt = new Date();
          startsAt.setMinutes(startsAt.getMinutes() + startInMinutes);
          const endsAt = new Date(startsAt);
          endsAt.setMinutes(endsAt.getMinutes() + durationMinutes);
          mutation.mutate({
            connectorId: selected,
            endsAt: endsAt.toISOString(),
            startsAt: startsAt.toISOString(),
          });
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 22, marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '800' },
  successTitle: { fontSize: 22, fontWeight: '900', marginBottom: 12 },
});

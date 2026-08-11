import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, StyleSheet, Text } from 'react-native';

import { api } from '@/api';
import { useAuth } from '@/auth/AuthProvider';
import { AppButton } from '@/components/AppButton';
import { AppCard } from '@/components/AppCard';
import { AppHeader } from '@/components/AppHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/AsyncState';
import { Screen } from '@/components/Screen';
import { privateQueryKey } from '@/query/private-query-key';
import type { Reservation } from '@/types/domain';
import { useAppTheme } from '@/theme/ThemeProvider';
import { formatDateTime } from '@/utils/format';

const cancellable = new Set<Reservation['status']>(['PENDING', 'CONFIRMED']);

export default function ReservationsScreen() {
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const client = useQueryClient();
  const reservationsKey = privateQueryKey(user, 'reservations');
  const query = useQuery({
    queryFn: () => api.reservations.list(),
    queryKey: reservationsKey,
  });
  const cancel = useMutation({
    mutationFn: (reservation: Reservation) =>
      api.reservations.cancel(
        reservation.id,
        reservation.version,
        `mobile-cancel-${reservation.id}-${Date.now()}`,
        'Cancelada pelo motorista.',
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: reservationsKey }),
  });

  return (
    <Screen>
      <AppHeader canGoBack title="Reservas" />
      {query.isLoading ? <LoadingState title="Carregando reservas" /> : null}
      {query.isError ? (
        <ErrorState
          actionLabel="Tentar novamente"
          onAction={() => void query.refetch()}
          title="Nao foi possivel carregar as reservas"
        />
      ) : null}
      {query.data?.length ? (
        query.data.map((reservation) => (
          <AppCard key={reservation.id}>
            <Text style={[styles.title, { color: colors.text }]}>{reservation.station.name}</Text>
            <Text style={[styles.status, { color: colors.primary }]}>{reservation.status}</Text>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              {reservation.connector.plugType} - {reservation.connector.code}
            </Text>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              {formatDateTime(reservation.startsAt)} ate {formatDateTime(reservation.endsAt)}
            </Text>
            {reservation.cancellationReason ? (
              <Text style={[styles.body, { color: colors.danger }]}>
                {reservation.cancellationReason}
              </Text>
            ) : null}
            {cancellable.has(reservation.status) ? (
              <AppButton
                label="Cancelar reserva"
                loading={cancel.isPending && cancel.variables?.id === reservation.id}
                onPress={() =>
                  Alert.alert('Cancelar reserva?', 'O horario sera liberado para outro motorista.', [
                    { style: 'cancel', text: 'Manter' },
                    { style: 'destructive', text: 'Cancelar', onPress: () => cancel.mutate(reservation) },
                  ])
                }
                variant="outline"
              />
            ) : null}
          </AppCard>
        ))
      ) : !query.isLoading && !query.isError ? (
        <EmptyState title="Nenhuma reserva encontrada" />
      ) : null}
      {cancel.error ? (
        <Text accessibilityRole="alert" style={{ color: colors.danger }}>{cancel.error.message}</Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 14, marginTop: 6 },
  status: { fontSize: 12, fontWeight: '900', marginTop: 6 },
  title: { fontSize: 17, fontWeight: '800' },
});

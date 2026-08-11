import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/api';
import { useAuth } from '@/auth/AuthProvider';
import { AppButton } from '@/components/AppButton';
import { AppCard } from '@/components/AppCard';
import { AppHeader } from '@/components/AppHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/AsyncState';
import { Screen } from '@/components/Screen';
import { privateQueryKey } from '@/query/private-query-key';
import { useAppTheme } from '@/theme/ThemeProvider';
import { formatDateTime } from '@/utils/format';

export default function NotificationsScreen() {
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const client = useQueryClient();
  const notificationsKey = privateQueryKey(user, 'notifications');
  const notifications = useQuery({
    queryFn: () => api.notifications.list(),
    queryKey: notificationsKey,
  });
  const markAll = useMutation({
    mutationFn: () => api.notifications.markAllRead(),
    onSuccess: () => client.invalidateQueries({ queryKey: notificationsKey }),
  });
  const markRead = useMutation({
    mutationFn: (notificationId: string) => api.notifications.markRead(notificationId),
    onSuccess: () => client.invalidateQueries({ queryKey: notificationsKey }),
  });

  return (
    <Screen>
      <AppHeader canGoBack title="Notificacoes" subtitle="Reservas, recargas, pagamentos e suporte." />
      <AppButton
        disabled={!notifications.data?.some((item) => !item.readAt)}
        label="Marcar todas como lidas"
        loading={markAll.isPending}
        onPress={() => markAll.mutate()}
        variant="outline"
      />
      {notifications.isLoading ? <LoadingState title="Carregando notificacoes" /> : null}
      {notifications.isError ? (
        <ErrorState actionLabel="Tentar novamente" onAction={() => void notifications.refetch()} title="Falha ao carregar notificacoes" />
      ) : null}
      {notifications.data?.map((notification) => (
        <AppCard key={notification.id}>
          <View style={styles.heading}>
            <Text style={[styles.title, { color: colors.text }]}>{notification.title}</Text>
            {!notification.readAt ? <View accessibilityLabel="Nao lida" style={[styles.dot, { backgroundColor: colors.primary }]} /> : null}
          </View>
          <Text style={[styles.body, { color: colors.textMuted }]}>{notification.body}</Text>
          <Text style={[styles.date, { color: colors.textMuted }]}>{formatDateTime(notification.createdAt)}</Text>
          {!notification.readAt ? (
            <AppButton label="Marcar como lida" onPress={() => markRead.mutate(notification.id)} variant="outline" />
          ) : null}
        </AppCard>
      ))}
      {!notifications.isLoading && !notifications.isError && !notifications.data?.length ? (
        <EmptyState title="Nenhuma notificacao" />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  date: { fontSize: 12, marginTop: 8 },
  dot: { borderRadius: 5, height: 10, width: 10 },
  heading: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  title: { flex: 1, fontSize: 17, fontWeight: '800' },
});

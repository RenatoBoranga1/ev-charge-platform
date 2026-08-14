import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/api';
import { useAuth } from '@/auth/AuthProvider';
import { AppCard } from '@/components/AppCard';
import { AppHeader } from '@/components/AppHeader';
import { ErrorState, LoadingState } from '@/components/AsyncState';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { ProfileMenuRow } from '@/components/ProfileMenuRow';
import { Screen } from '@/components/Screen';
import { MetricTile, SectionHeader, SolisIdCard, useFeedback } from '@/design-system';
import { privateQueryKey } from '@/query/private-query-key';
import { useAppTheme } from '@/theme/ThemeProvider';
import { formatCurrency } from '@/utils/format';

export default function ProfileScreen() {
  const { signOut, user: sessionUser } = useAuth();
  const { colors } = useAppTheme();
  const feedback = useFeedback();
  const queryClient = useQueryClient();
  const [deleteVisible, setDeleteVisible] = useState(false);
  const profileKey = privateQueryKey(sessionUser, 'profile');
  const profile = useQuery({
    queryKey: profileKey,
    queryFn: () => api.users.getMe(),
  });
  const deletion = useMutation({
    mutationFn: () => api.users.requestDeletion(profile.data?.recordVersion ?? 0),
    onSuccess: async (updated) => {
      queryClient.setQueryData(profileKey, updated);
      await queryClient.invalidateQueries({ queryKey: profileKey });
      setDeleteVisible(false);
      feedback.showSnackbar('Solicitação de exclusão registrada.');
    },
    onError: (error) => feedback.showToast(error.message, { tone: 'danger' }),
  });

  if (profile.isLoading) {
    return (
      <Screen>
        <LoadingState title="Carregando perfil" />
      </Screen>
    );
  }
  if (profile.isError) {
    return (
      <Screen>
        <ErrorState
          actionLabel="Tentar novamente"
          message={profile.error.message}
          onAction={() => void profile.refetch()}
          title="Não foi possível carregar seu perfil"
        />
      </Screen>
    );
  }
  if (!profile.data) return null;
  const user = profile.data;

  const location = [user.city, user.state, user.country].filter(Boolean).join(' · ');
  return (
    <Screen>
      <AppHeader
        actionLabel="Editar"
        onAction={() => router.push('/(tabs)/profile/edit')}
        title="Sua conta Solis"
      />
      <SolisIdCard
        email={user.email}
        location={location}
        name={user.name}
        {...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {})}
      />

      <SectionHeader actionLabel="Ver mais" onAction={() => router.push('/(tabs)/history')} title="Seu impacto" />
      <View style={styles.metrics}>
        <MetricTile icon="flash" label="Energia" tone="energy" value={`${user.totalEnergyKwh.toFixed(1)} kWh`} />
        <MetricTile icon="leaf-outline" label="CO₂ evitado" tone="positive" value={`${user.avoidedCo2Kg.toFixed(1)} kg`} />
        <MetricTile icon="receipt-outline" label="Sessões" value={String(user.chargingSessions)} />
        <MetricTile icon="wallet-outline" label="Economia" tone="positive" value={formatCurrency(user.estimatedSavings)} />
      </View>

      {user.accountDeletionRequestedAt ? (
        <AppCard>
          <Text accessibilityRole="alert" style={[styles.notice, { color: colors.danger }]}>
            Sua solicitação de exclusão está em análise. Seus dados não foram removidos
            automaticamente.
          </Text>
        </AppCard>
      ) : null}

      <SectionHeader title="Conta e serviços" />
      <AppCard>
        <ProfileMenuRow
          icon="calendar-outline"
          label="Reservas"
          onPress={() => router.push('/(tabs)/profile/reservations')}
        />
        <ProfileMenuRow
          icon="notifications-outline"
          label="Notificacoes"
          onPress={() => router.push('/(tabs)/profile/notifications' as never)}
        />
        <ProfileMenuRow
          icon="headset-outline"
          label="Suporte"
          onPress={() => router.push('/(tabs)/profile/support')}
        />
        <ProfileMenuRow
          icon="wallet-outline"
          label="Carteira Solis"
          onPress={() => router.push('/(tabs)/profile/wallet' as never)}
        />
        <ProfileMenuRow
          icon="card-outline"
          label="Pagamentos"
          onPress={() => router.push('/(tabs)/profile/payment-center' as never)}
        />
        <ProfileMenuRow
          icon="time-outline"
          label="Histórico de recargas"
          onPress={() => router.push('/(tabs)/profile/charging-history')}
        />
        <ProfileMenuRow
          icon="settings-outline"
          label="Preferências e privacidade"
          onPress={() => router.push('/(tabs)/profile/settings')}
        />
        <ProfileMenuRow
          icon="sparkles-outline"
          label="Preferências inteligentes"
          onPress={() => router.push('/(tabs)/profile/smart-preferences' as never)}
        />
        <ProfileMenuRow
          icon="chatbubble-ellipses-outline"
          label="Assistente Solis"
          onPress={() => router.push('/(tabs)/profile/assistant' as never)}
        />
        <ProfileMenuRow
          danger
          icon="trash-outline"
          label="Excluir conta"
          onPress={() => setDeleteVisible(true)}
        />
        <ProfileMenuRow
          danger
          icon="log-out-outline"
          label="Sair"
          onPress={() => {
            void signOut().then(() => router.replace('/'));
          }}
        />
      </AppCard>

      <ConfirmationDialog
        confirmLabel="Solicitar exclusão"
        loading={deletion.isPending}
        message="Esta etapa registra sua solicitação conforme a LGPD. A remoção definitiva exigirá confirmação de identidade."
        onCancel={() => setDeleteVisible(false)}
        onConfirm={() => deletion.mutate()}
        title="Excluir sua conta?"
        visible={deleteVisible}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  notice: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
});

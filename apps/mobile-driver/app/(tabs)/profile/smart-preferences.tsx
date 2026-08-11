import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch, Text, View } from 'react-native';

import { api } from '@/api';
import { AppButton } from '@/components/AppButton';
import { AppCard } from '@/components/AppCard';
import { AppHeader } from '@/components/AppHeader';
import { ErrorState, LoadingState } from '@/components/AsyncState';
import { Screen } from '@/components/Screen';
import { useAppTheme } from '@/theme/ThemeProvider';

export default function SmartPreferencesScreen() {
  const { colors } = useAppTheme();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['smart', 'preferences'], queryFn: () => api.smart.preferences() });
  const update = useMutation({
    mutationFn: (enabled: boolean) => api.smart.updatePreferences({
      personalizationEnabled: enabled,
      recordVersion: query.data!.recordVersion,
    }),
    onSuccess: (data) => queryClient.setQueryData(['smart', 'preferences'], data),
  });

  if (query.isLoading) return <Screen><AppHeader title="Preferências inteligentes" /><LoadingState title="Carregando preferências" /></Screen>;
  if (query.isError || !query.data) return <Screen><AppHeader title="Preferências inteligentes" /><ErrorState title="Não foi possível carregar" message={query.error?.message ?? 'Tente novamente.'} actionLabel="Tentar novamente" onAction={() => void query.refetch()} /></Screen>;

  return (
    <Screen>
      <AppHeader title="Preferências inteligentes" subtitle="Você mantém o controle sobre a personalização" />
      <AppCard>
        <View style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>Personalizar recomendações</Text>
            <Text style={{ color: colors.textMuted, lineHeight: 20 }}>Usa apenas histórico agregado de recargas e suas escolhas explícitas.</Text>
          </View>
          <Switch accessibilityLabel="Personalizar recomendações" disabled={update.isPending} onValueChange={(value) => update.mutate(value)} value={query.data.personalizationEnabled} />
        </View>
      </AppCard>
      <AppCard>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}>O que foi inferido</Text>
        <Text style={{ color: colors.textMuted, lineHeight: 20, marginTop: 6 }}>{query.data.evidence}</Text>
        <Text style={{ color: colors.textMuted, lineHeight: 20, marginTop: 6 }}>Estações recorrentes: {query.data.inferred.preferredStationIds.length || 'nenhuma'}</Text>
      </AppCard>
      {update.isError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{update.error.message}</Text> : null}
      <AppButton label="Atualizar dados" variant="outline" onPress={() => void query.refetch()} />
    </Screen>
  );
}

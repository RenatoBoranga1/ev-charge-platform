import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/api';
import { useAuth } from '@/auth/AuthProvider';
import { AppButton } from '@/components/AppButton';
import { AppCard } from '@/components/AppCard';
import { AppHeader } from '@/components/AppHeader';
import { AppTextField } from '@/components/AppTextField';
import { EmptyState, ErrorState, LoadingState } from '@/components/AsyncState';
import { FilterChip } from '@/components/FilterChip';
import { Screen } from '@/components/Screen';
import { privateQueryKey } from '@/query/private-query-key';
import { useAppTheme } from '@/theme/ThemeProvider';
import { formatDateTime } from '@/utils/format';

const categories = ['CHARGING', 'PAYMENT', 'RESERVATION', 'STATION', 'ACCOUNT', 'OTHER'] as const;

export default function SupportScreen() {
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const client = useQueryClient();
  const ticketsKey = privateQueryKey(user, 'support-tickets');
  const [category, setCategory] = useState<(typeof categories)[number]>('CHARGING');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const tickets = useQuery({ queryFn: () => api.support.list(), queryKey: ticketsKey });
  const create = useMutation({
    mutationFn: () =>
      api.support.create({ category, message: message.trim(), subject: subject.trim() }),
    onSuccess: async () => {
      setMessage('');
      setSubject('');
      await client.invalidateQueries({ queryKey: ticketsKey });
    },
  });

  return (
    <Screen>
      <AppHeader canGoBack title="Ajuda Solis" subtitle="Atendimento com protocolo e acompanhamento." />
      <AppCard>
        <Text style={[styles.title, { color: colors.text }]}>Novo chamado</Text>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          Em caso de emergencia, afaste-se do equipamento e procure o responsavel pelo local.
        </Text>
        <View style={styles.categories}>
          {categories.map((item) => (
            <FilterChip
              key={item}
              label={item}
              onPress={() => setCategory(item)}
              selected={category === item}
            />
          ))}
        </View>
        <AppTextField
          label="Assunto"
          maxLength={160}
          onChangeText={setSubject}
          placeholder="Ex.: Conector nao liberou o cabo"
          value={subject}
        />
        <AppTextField
          label="Como podemos ajudar?"
          multiline
          numberOfLines={5}
          onChangeText={setMessage}
          placeholder="Descreva o problema com detalhes."
          style={styles.textArea}
          value={message}
        />
        <AppButton
          disabled={message.trim().length < 4 || subject.trim().length < 4}
          label="Enviar solicitacao"
          loading={create.isPending}
          onPress={() => create.mutate()}
        />
        {create.error ? (
          <Text accessibilityRole="alert" style={{ color: colors.danger }}>{create.error.message}</Text>
        ) : null}
      </AppCard>

      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Meus chamados</Text>
      {tickets.isLoading ? <LoadingState title="Carregando chamados" /> : null}
      {tickets.isError ? (
        <ErrorState actionLabel="Tentar novamente" onAction={() => void tickets.refetch()} title="Falha ao carregar chamados" />
      ) : null}
      {tickets.data?.map((ticket) => (
        <AppCard key={ticket.id}>
          <Text style={[styles.ticketCode, { color: colors.primary }]}>{ticket.referenceCode}</Text>
          <Text style={[styles.title, { color: colors.text }]}>{ticket.subject}</Text>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            {ticket.status} - {ticket.priority} - {formatDateTime(ticket.createdAt)}
          </Text>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            {ticket.messages.length} mensagem(ns)
          </Text>
        </AppCard>
      ))}
      {!tickets.isLoading && !tickets.isError && !tickets.data?.length ? (
        <EmptyState title="Nenhum chamado aberto" />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 12 },
  textArea: { minHeight: 120, paddingTop: 14, textAlignVertical: 'top' },
  ticketCode: { fontSize: 12, fontWeight: '900' },
  title: { fontSize: 18, fontWeight: '800' },
});

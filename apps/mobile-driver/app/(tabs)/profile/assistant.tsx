import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, Text, TextInput } from 'react-native';

import { api } from '@/api';
import { AppButton } from '@/components/AppButton';
import { AppCard } from '@/components/AppCard';
import { AppHeader } from '@/components/AppHeader';
import { Screen } from '@/components/Screen';
import { useAppTheme } from '@/theme/ThemeProvider';

export default function AssistantScreen() {
  const { colors } = useAppTheme();
  const [message, setMessage] = useState('Qual estação é melhor para mim?');
  const mutation = useMutation({ mutationFn: () => api.smart.assistant(message) });
  return (
    <Screen>
      <AppHeader title="Assistente Solis" subtitle="Consultas seguras sobre sua mobilidade" />
      <AppCard><Text style={[styles.notice, { color: colors.textMuted }]}>O assistente não executa pagamentos, comandos OCPP ou consultas livres ao banco. Confira sempre os dados antes de decidir.</Text></AppCard>
      <TextInput
        accessibilityLabel="Mensagem para o assistente"
        multiline
        onChangeText={setMessage}
        placeholder="Pergunte sobre estações, veículos ou sua sessão"
        placeholderTextColor={colors.textMuted}
        style={[styles.input, { borderColor: colors.border, color: colors.text }]}
        value={message}
      />
      <AppButton disabled={!message.trim()} label="Perguntar" loading={mutation.isPending} onPress={() => mutation.mutate()} />
      {mutation.data ? <AppCard><Text accessibilityLiveRegion="polite" style={[styles.answer, { color: colors.text }]}>{mutation.data.message}</Text></AppCard> : null}
      {mutation.isError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{mutation.error.message}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  answer: { fontSize: 15, lineHeight: 22 },
  input: { borderRadius: 16, borderWidth: 1, minHeight: 120, padding: 14, textAlignVertical: 'top' },
  notice: { fontSize: 13, lineHeight: 20 },
});

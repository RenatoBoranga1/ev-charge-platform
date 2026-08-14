import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from './Avatar';
import { useAppTheme } from '@/theme/ThemeProvider';

interface SolisIdCardProps {
  avatarUrl?: string;
  email: string;
  location?: string;
  name: string;
}

export function SolisIdCard({ avatarUrl, email, location, name }: SolisIdCardProps) {
  const { colors, radii, shadows, typeScale } = useAppTheme();
  return (
    <View
      accessibilityLabel={`Solis ID de ${name}. ${email}${location ? `. ${location}` : ''}. Conta protegida.`}
      style={[styles.card, shadows.level3, { backgroundColor: colors.energySurface, borderRadius: radii.xl }]}
    >
      <View style={styles.topLine}>
        <Text style={[typeScale.labelMedium, styles.eyebrow, { color: colors.energyGlow }]}>SOLIS ID</Text>
        <Ionicons color={colors.energyPositive} name="shield-checkmark" size={22} />
      </View>
      <View style={styles.identity}>
        <View style={[styles.avatarRing, { borderColor: colors.energyGlow }]}>
          <Avatar name={name} size={70} {...(avatarUrl ? { source: { uri: avatarUrl } } : {})} />
        </View>
        <View style={styles.copy}>
          <Text style={[typeScale.titleLarge, { color: '#FFFFFF' }]}>{name}</Text>
          <Text numberOfLines={1} style={[typeScale.bodySmall, { color: '#DDEEFF' }]}>{email}</Text>
          {location ? <Text style={[typeScale.bodySmall, { color: '#DDEEFF' }]}>{location}</Text> : null}
          <View style={[styles.badge, { backgroundColor: 'rgba(74, 222, 159, 0.16)' }]}>
            <Ionicons color={colors.energyPositive} name="lock-closed" size={13} />
            <Text style={[styles.badgeText, { color: colors.energyPositive }]}>Conta protegida</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  avatarRing: { borderRadius: 40, borderWidth: 2, padding: 3 },
  badge: { alignItems: 'center', alignSelf: 'flex-start', borderRadius: 999, flexDirection: 'row', gap: 5, marginTop: 8, paddingHorizontal: 9, paddingVertical: 5 },
  badgeText: { fontSize: 11, fontWeight: '800' },
  card: { gap: 18, overflow: 'hidden', padding: 20 },
  copy: { flex: 1, gap: 3 },
  eyebrow: { letterSpacing: 1.4 },
  identity: { alignItems: 'center', flexDirection: 'row', gap: 15 },
  topLine: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
});

import {
  darkColors,
  lightColors,
  motion,
  radii,
  spacing,
} from '@solis/design-tokens';
import type { TenantRuntimeConfiguration } from '@solis/admin-contracts';

export type WebTheme = 'dark' | 'light';

export type ThemeMode = 'dark' | 'light' | 'system';

export function resolveThemeMode(mode: ThemeMode): WebTheme {
  if (mode !== 'system') return mode;
  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function applyThemeTokens(
  theme: WebTheme,
  branding?: TenantRuntimeConfiguration['branding'],
): void {
  const colors = theme === 'dark' ? darkColors : lightColors;
  const root = document.documentElement;
  root.dataset.theme = theme;
  const variables: Record<string, string> = {
    '--background': colors.background,
    '--border': colors.border,
    '--danger': colors.danger,
    '--focus': colors.focus,
    '--muted': colors.textMuted,
    '--primary': branding?.primaryColor ?? colors.primary,
    '--primary-container': colors.primaryContainer,
    '--solar': branding?.accentColor ?? colors.solarAccent,
    '--success': colors.success,
    '--surface': colors.surface,
    '--surface-high': colors.surfaceContainerHigh,
    '--surface-variant': colors.surfaceVariant,
    '--sustainability': branding?.sustainabilityColor ?? colors.sustainabilityAccent,
    '--brand-sidebar': branding?.secondaryColor ?? '#071A38',
    '--text': colors.text,
    '--warning': colors.warning,
    '--radius': `${radii.md}px`,
    '--space': `${spacing.lg}px`,
    '--motion': `${motion.durationMedium}ms`,
  };
  for (const [name, value] of Object.entries(variables)) {
    root.style.setProperty(name, value);
  }
}

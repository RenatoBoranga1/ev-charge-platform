import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Pressable, Text } from 'react-native';

import { AuthProvider, getInitialRoute, useAuth } from '@/auth/AuthProvider';
import { tokenStorage } from '@/auth/token-storage';
import { api } from '@/api';
import { mockProfile } from '@/mocks/data';
import { useChargingStore } from '@/stores/charging-store';
import { usePreferencesStore } from '@/stores/preferences-store';

jest.mock('@/api', () => ({
  api: {
    auth: { login: jest.fn(), register: jest.fn() },
    users: { getMe: jest.fn() },
  },
}));

jest.mock('@/auth/token-storage', () => ({
  tokenStorage: {
    clearTokens: jest.fn(),
    getTokens: jest.fn(),
    setTokens: jest.fn(),
  },
}));

const profile = { ...mockProfile, email: 'driver@example.com' };

function Harness() {
  const auth = useAuth();
  return (
    <>
      <Text testID="status">
        {auth.isLoading ? 'loading' : auth.user?.email ?? 'anonymous'}
      </Text>
      <Pressable
        testID="login"
        onPress={() =>
          void auth.signIn({ email: profile.email, password: 'password' })
        }
      />
      <Pressable testID="logout" onPress={() => void auth.signOut()} />
    </>
  );
}

function renderAuth(queryClient = new QueryClient()) {
  return {
    queryClient,
    screen: render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Harness />
        </AuthProvider>
      </QueryClientProvider>,
    ),
  };
}

describe('AuthProvider', () => {
  it('selects public and private initial routes', () => {
    expect(getInitialRoute(false)).toBe('/(auth)/login');
    expect(getInitialRoute(true)).toBe('/(tabs)/stations');
  });

  it('restores, creates and clears a secure session', async () => {
    jest.mocked(tokenStorage.getTokens).mockResolvedValue(null);
    jest.mocked(api.auth.login).mockResolvedValue({
      tokens: { accessToken: 'access', refreshToken: 'refresh' },
      user: profile,
    });

    const queryClient = new QueryClient();
    queryClient.setQueryData(['tenant', profile.tenantId, 'user', profile.id], {
      private: true,
    });
    const { screen } = renderAuth(queryClient);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));

    fireEvent.press(screen.getByTestId('login'));
    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent(profile.email),
    );
    expect(tokenStorage.setTokens).toHaveBeenCalledWith({
      accessToken: 'access',
      refreshToken: 'refresh',
    });
    useChargingStore.getState().selectVehicle('tenant-a-vehicle');
    usePreferencesStore.getState().toggle('promotions');

    fireEvent.press(screen.getByTestId('logout'));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
    expect(tokenStorage.clearTokens).toHaveBeenCalled();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(useChargingStore.getState().selectedVehicleId).toBeNull();
    expect(usePreferencesStore.getState().promotions).toBe(false);
  });

  it('clears invalid persisted tokens', async () => {
    jest.mocked(tokenStorage.getTokens).mockResolvedValue({
      accessToken: 'expired',
      refreshToken: 'expired',
    });
    jest.mocked(api.users.getMe).mockRejectedValue(new Error('expired'));

    const { screen } = renderAuth();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
    expect(tokenStorage.clearTokens).toHaveBeenCalled();
  });
});

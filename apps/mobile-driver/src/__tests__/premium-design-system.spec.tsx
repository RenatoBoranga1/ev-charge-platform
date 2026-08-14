import { fireEvent, render } from '@testing-library/react-native';

import { EnergyPulse, MetricTile, SectionHeader, SolisIdCard } from '@/design-system';
import { ThemeProvider } from '@/theme/ThemeProvider';

const renderWithTheme = (node: React.ReactElement) => render(<ThemeProvider>{node}</ThemeProvider>);

describe('premium design system', () => {
  it('exposes the energy pulse as an accessible progress indicator', () => {
    const screen = renderWithTheme(
      <EnergyPulse label="Bateria estimada" progress={62} supportingText="218 km adicionados" />,
    );
    expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({ max: 100, min: 0, now: 62 });
  });

  it('renders semantic metrics without losing their accessible context', () => {
    const screen = renderWithTheme(
      <MetricTile icon="flash" label="Energia" tone="energy" trend="12% acima" value="89,3 kWh" />,
    );
    expect(screen.getByLabelText('Energia: 89,3 kWh. 12% acima')).toBeTruthy();
  });

  it('keeps section actions discoverable and interactive', () => {
    const onAction = jest.fn();
    const screen = renderWithTheme(
      <SectionHeader actionLabel="Ver mais" onAction={onAction} title="Seu desempenho" />,
    );
    fireEvent.press(screen.getByRole('button', { name: 'Ver mais' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('presents a protected Solis identity without exposing additional data', () => {
    const screen = renderWithTheme(<SolisIdCard email="marina@example.com" location="São Paulo · SP" name="Marina Souza" />);
    expect(screen.getByLabelText(/Solis ID de Marina Souza.*Conta protegida/)).toBeTruthy();
    expect(screen.getByText('Conta protegida')).toBeTruthy();
  });
});
